/// <reference path="../pb_data/types.d.ts" />
// 所有公开结论只能由此路由变更。复核旧页面时必须比较审计链头，避免覆盖并发审核。
routerAdd(
  "POST",
  "/api/lemo/kit-tags",
  (e) => {
    const b = e.requestInfo().body || {};
    const bad = () => {
      throw new BadRequestError("资料已变更或参数无效，请刷新再试");
    };
    if (
      !["submit", "apply", "approve", "reject", "undo"].includes(b.action) ||
      typeof b.kit !== "string"
    )
      bad();
    let head = "";
    e.app.runInTransaction((tx) => {
      const actor = tx.findRecordById("users", e.auth.id);
      if (
        actor.getBool("isBanned") ||
        (b.action !== "submit" && !actor.getBool("isAdmin"))
      )
        throw new ForbiddenError("无操作权限");
      const kit = tx.findRecordById("kits", b.kit);
      const tags = require(__hooks + "/_kitTagEdition.js");
      if (tags.paired()) {
        if (e.request.url.query().get("siteCatalog") !== "1" || !kit.getBool("siteCatalog") || kit.getBool("siteRetired")) bad();
      } else if (e.request.url.query().get("siteCatalog")) bad();
      const edition = tags.key(kit);
      if (!edition || edition !== b.edition) bad();
      const make = (table, data) => {
        const row = new Record(tx.findCollectionByNameOrId(table));
        row.set("kit", kit.id);
        row.set("edition", edition);
        for (const key in data) row.set(key, data[key]);
        tx.save(row);
        return row;
      };
      const note = b.note || "";
      if (typeof note !== "string" || note.length > 300) bad();
      const check = (items) => {
        if (!Array.isArray(items) || !items.length || items.length > 24) bad();
        const ids = [];
        return items.map((item) => {
          if (
            !item ||
            typeof item.tagId !== "string" ||
            ids.includes(item.tagId) ||
            !["present", "absent", "unknown"].includes(item.polarity) ||
            ![
              "intrinsic",
              "default",
              "alternative",
              "included",
              "optional",
              "display",
              "unknown",
            ].includes(item.scope)
          )
            bad();
          ids.push(item.tagId);
          if (
            !(
              item.polarity === "absent" &&
              /^legacy\.[3-9][0-9a-f]{3}(_[3-9][0-9a-f]{3}){1,7}$/.test(
                item.tagId,
              )
            ) &&
            !tx.findRecordsByFilter(
              "kit_tag_definitions",
              "code={:code}",
              "",
              1,
              0,
              { code: item.tagId },
            ).length
          )
            bad();
          return {
            tagId: item.tagId,
            scope: item.scope,
            polarity: item.polarity,
          };
        });
      };
      if (b.action === "submit") {
        const changes = check(b.changes);
        if (changes.length > 2 || typeof (b.image || "") !== "string") bad();
        make("kit_tag_proposals", {
          owner: actor.id,
          status: "pending",
          target: changes[0].tagId,
          payload: JSON.stringify(changes),
          note,
          image: b.image || "",
        });
        return;
      }
      const current = tx.findRecordsByFilter(
        "kit_tag_decisions",
        "kit={:id} && edition={:ed}",
        "",
        1,
        0,
        { id: kit.id, ed: edition },
      )[0];
      const previous = current ? current.getString("head") : "";
      if (previous !== b.head) bad();
      const before = current ? current.getString("payload") : "[]";
      let after = before;
      let proposal = "";
      if (b.action === "undo") {
        if (!previous) bad();
        const last = tx.findRecordById("kit_tag_audits", previous);
        if (last.getString("action") === "undo") bad();
        after = last.getString("before");
        proposal = last.getString("proposal");
        if (proposal) {
          const p = tx.findRecordById("kit_tag_proposals", proposal);
          p.set("status", "pending");
          tx.save(p);
        }
      } else {
        let changes = b.changes;
        if (b.action !== "apply") {
          const p = tx.findRecordById("kit_tag_proposals", b.proposal);
          if (
            p.getString("kit") !== kit.id ||
            p.getString("edition") !== edition ||
            p.getString("status") !== "pending"
          )
            bad();
          proposal = p.id;
          changes = JSON.parse(p.getString("payload"));
          p.set("status", b.action === "approve" ? "approved" : "rejected");
          tx.save(p);
        }
        if (b.action !== "reject") {
          const edits = check(changes);
          after = JSON.stringify(
            JSON.parse(before)
              .filter((old) => !edits.some((x) => x.tagId === old.tagId))
              .concat(edits),
          );
        }
      }
      head = make("kit_tag_audits", {
        actor: actor.id,
        action: b.action,
        proposal,
        before,
        after,
        reason: note,
        previous,
      }).id;
      if (current) {
        current.set("head", head);
        current.set("payload", after);
        tx.save(current);
      } else make("kit_tag_decisions", { head, payload: after });
    });
    return e.json(200, { head });
  },
  $apis.requireAuth("users"),
);
