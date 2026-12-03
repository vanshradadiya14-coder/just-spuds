import { Link } from 'react-router-dom'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function NotFoundPage() {
  useDocumentMeta({
    title: 'Page Not Found',
    description: 'That page doesn’t exist. Browse the Just Spuds Aylesbury menu instead.',
  })

  return (
    <div className="min-h-[82vh] bg-[#F5F4F1] px-5 pb-28 pt-[150px] sm:pt-[180px] flex items-center justify-center text-center">
      <div className="editorial-card w-full max-w-md rounded-[30px] p-9 sm:p-11">
        <span className="font-mono text-[11px] uppercase tracking-[0.26em] text-[#9A5B1E]">
          Error 404
        </span>
        <h1 className="mt-4 display display-tight text-[42px] sm:text-[52px] text-[#1E1E1C]">
          Nothing <span className="italic text-[#9A5B1E]">here</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xs font-body text-[14px] leading-relaxed text-[#57554F]">
          That page doesn&rsquo;t exist — our piping hot British jacket potatoes do, though.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/menu"
            className="w-full sm:w-auto rounded-full bg-[#1E1E1C] px-7 py-3.5 font-body text-[11px] font-bold uppercase tracking-[0.16em] text-white transition hover:bg-[#33322E]"
          >
            Browse Menu →
          </Link>
          <Link
            to="/"
            className="w-full sm:w-auto rounded-full border border-[#1E1E1C]/15 bg-[#F5F4F1] px-6 py-3.5 font-body text-[11px] font-semibold uppercase tracking-[0.16em] text-[#1E1E1C] hover:border-[#1E1E1C]/40 transition"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  )
}
