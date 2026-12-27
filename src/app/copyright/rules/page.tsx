import Link from "next/link";
import TopBar from "@/components/ui/TopBar";
export const metadata = { title: "作品版权与使用许可" };
export default function Rules() {
  return (
    <>
      <TopBar title="版权保护规则" showBack backHref="/copyright" />
      <main className="lm-page lm-col" style={{ maxWidth: 720, gap: 16 }}>
        <h1 className="lm-section-title">作品版权与使用许可</h1>
        <p className="lm-meta">
          投稿声明第 1 版 · 适用于作品广场、改件和公开展品的版权争议处理。请在投稿或使用前核对具体作品的授权。
        </p>
        <h2 className="lm-section-title">一、版权保护规则</h2>
        <p>
          只分享自己有权公开的内容。拍摄实物、购买模型、自己绘图或建模，都不能代替对他人角色、图纸、零件或素材的必要授权。请勿上传无权传播的付费资源、扫描件或翻模文件。
        </p>
        <p>
          平台可因争议暂时停止预览、下载或展示，保存必要证据并人工复核。文件相同只触发复核，不自动判定违规。公开展示不代表平台已核实全部权利。
        </p>
        <h2 className="lm-section-title">二、作品投稿及授权协议</h2>
        <p>
          你保留自己享有的权利。提交时确认有权发布本次图文和文件，授权乐模为提供服务存储、转换、公开展示，并按所选范围提供下载和使用。改作、第三方授权或开放许可请保留授权依据，在公开介绍标明原作者、出处、许可及改动。原许可与选项不兼容时，请勿投稿。
        </p>
        <p>
          补传、变更授权或补签以实际确认时间留档。旧作品不自动扩大许可。撤回只能停止后续提供，不能收回已下载副本。
        </p>
        <h2 className="lm-section-title" id="download">
          三、改件下载与使用许可
        </h2>
        <p>
          在线体验只供查看。展示档是处理后的文件，原始档为作者提交的文件。可下载的档位与允许的用途分别以作品页为准。
        </p>
        <ul>
          <li>个人打印仅供本人非商业制作。</li>
          <li>个人打印和非商用改作允许本人修改并自用。</li>
          <li>
            上述选项均不授予商业使用、出售打印成品、转售文件、重新上传或再分发的权限。另有有效授权的按其范围使用。
          </li>
        </ul>
        <p>旧作品未注明用途时请先征得权利人许可。署名不能代替授权。</p>
        <h2 className="lm-section-title">四、投诉与申辩指引</h2>
        <p>
          从详情页提交权利人或代理人真实身份、联系信息、作品位置、权属或代理证明及侵权初步证据。请保管私人回执码，凭码查询或补充材料。作者可登录版权中心提交本人真实身份、联系信息、不侵权理由和初步证据，后续仍可补证。请对材料真实性负责。
        </p>
        <p>
          平台将核验材料，转达必要通知、声明和处理结果。权利人可向有关部门投诉或向人民法院起诉，请及时补充受理情况。平台结合适用规则和争议进展复核处理。请勿在公开介绍中填写私人信息，提交材料时遮盖无关证件号码。
        </p>
        <Link className="lm-product-link" href="/copyright">
          投诉、查回执或申辩
        </Link>
        <h2 className="lm-section-title">五、版权违规处理规则</h2>
        <p>
          管理员核实后才记录违规。同一作者的相同文件指纹或同一无指纹作品去重，默认滚动统计 180
          天。首次警告，第二次暂停改件公开投稿 7 天，第三次起暂停广场和改件公开投稿 30
          天。严重恶意行为可经人工核验调整至 180 天。限制期间仍可使用私人展柜、保存草稿和申辩。
        </p>
        <p>申辩成立后撤销相应记录、重算限制。展示恢复仍需通过原有审核，展品保持私密，由作者自行选择是否公开。</p>
        <Link className="lm-product-link" href="/me/parts">
          查看投稿和补签授权
        </Link>
        <a
          href="https://www.samr.gov.cn/zw/zfxxgk/fdzdgknr/bgt/art/2023/art_60fb3863b7364b759123a42d1df568ca.html"
          className="lm-product-link"
          rel="noreferrer"
          target="_blank"
        >
          参考《民法典》第一千一百九十五至一千一百九十七条
        </a>
      </main>
    </>
  );
}
