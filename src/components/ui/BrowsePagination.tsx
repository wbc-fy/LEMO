import Link from "next/link";

export default function BrowsePagination({ page, totalPages, href }: {
  page: number;
  totalPages: number;
  href: (page: number) => string;
}) {
  if (totalPages <= 1 && page <= 1) return null;
  return (
    <nav className="lm-browse__pagination" aria-label="分页">
      {page > 1 ? <Link className="lm-btn lm-btn--secondary" href={href(page - 1)}>上一页</Link> : null}
      <span className="lm-muted">第 {page} 页</span>
      {page < totalPages ? <Link className="lm-btn lm-btn--secondary" href={href(page + 1)}>下一页</Link> : null}
    </nav>
  );
}
