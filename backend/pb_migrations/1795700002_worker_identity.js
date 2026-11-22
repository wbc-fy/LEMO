/// <reference path="../pb_data/types.d.ts" />
migrate((app) => {
  const identity = new Collection({ type: "auth", name: "processing_workers" });
  app.save(identity);
  const worker = `@request.auth.collectionId = '${identity.id}'`;
  const jobs = app.findCollectionByNameOrId("upload_jobs");
  jobs.listRule = "(" + jobs.listRule + ") || " + worker;
  jobs.viewRule = jobs.listRule;
  jobs.updateRule = worker + " && @request.body.ownerId:changed = false && @request.body.partId:changed = false && @request.body.inputKey:changed = false && @request.body.partDeletedAt:changed = false";
  app.save(jobs);
  const reservations = app.findCollectionByNameOrId("upload_reservations");
  reservations.listRule = worker;
  reservations.deleteRule = worker + " && consumed = false";
  app.save(reservations);
});
