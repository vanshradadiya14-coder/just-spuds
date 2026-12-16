import { Link } from 'react-router-dom'
import { useDocumentMeta } from '../hooks/useDocumentMeta'

export default function NotFoundPage() {
  useDocumentMeta({
    title: 'Page Not Found',
    description: 'That page doesn’t exist. Browse the Just Spuds Aylesbury menu instead.',
    noindex: true,
  })

  return (
    <div className="min-h-[82vh] bg-[#FAF8F4] px-5 pb-28 pt-[150px] sm:pt-[180px] flex items-center justify-center text-center">
      <div className="editorial-card w-full max-w-md rounded-[32px] p-9 sm:p-11">
        <span className="font-mono text-[11px] font-bold uppercase tracking-[0.24em] text-[#1D5C3E]">
          Error 404
        </span>
        <h1 className="mt-3 font-editorial text-[40px] sm:text-[50px] font-extrabold leading-[0.98] text-[#0E291E]">
          Nothing{' '}
          <span className="font-serif-accent italic font-normal text-[#1D5C3E] text-[48px] sm:text-[60px]">
            here
          </span>
        </h1>
        <p className="mx-auto mt-4 max-w-xs font-editorial text-[14px] leading-relaxed text-[#4E5C55]">
          That page doesn&rsquo;t exist — our piping hot, fluffy British jacket potatoes do, though.
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/menu"
            className="w-full sm:w-auto rounded-full bg-[#0E291E] px-7 py-3.5 font-editorial text-[13px] font-bold text-white transition hover:bg-[#183D2E]"
          >
            Browse Menu →
          </Link>
          <Link
            to="/"
            className="w-full sm:w-auto rounded-full border border-[#0E291E]/15 bg-[#FAF8F4] px-6 py-3.5 font-editorial text-[13px] font-bold text-[#0E291E] hover:border-[#0E291E]/40 transition"
          >
            Go Home
          </Link>
        </div>
      </div>
    </div>
  )
}
