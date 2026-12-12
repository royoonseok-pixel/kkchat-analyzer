import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { KoreanWordCloud } from '@/components/KoreanWordCloud'
import { GlassButton, GlassCard, GlassTabs } from '@/components/liquid-glass'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { GlassCounter } from '@/components/liquid-glass/glass-counter'
import { GlassSelect } from '@/components/liquid-glass/glass-select'
import {
  analyzeReplySpeeds,
  analyzeWordsAndLaughs,
  decodeCsvBytes,
  formatDurationKo,
  parseAndAnalyzeBase,
  type BaseAnalysisResult,
} from '@/lib/kakaoAnalytics'

type TabKey = 'basic' | 'time' | 'word' | 'reply'

const TAB_OPTIONS = [
  { value: 'basic' as const, label: '기본 통계' },
  { value: 'time' as const, label: '시간 분석' },
  { value: 'word' as const, label: '단어 분석' },
  { value: 'reply' as const, label: '답장 속도' },
]

const UploadSvg = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
)

const FileSvg = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
    <polyline points="14 2 14 8 20 8" />
  </svg>
)

/**
 * Architectural hairline grid backdrop matching bilalgursen/liquid-glass official stage design.
 * Fine 1px neutral rules let the clear WebGL2 glass bend subtle geometry at its rim without gaudy colors.
 */
function RuledGridBackdrop({ rows = 7 }: { rows?: number }) {
  const cols = 24
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 grid overflow-hidden rounded-2xl"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: cols * rows }, (_, i) => {
        const col = i % cols
        const row = Math.floor(i / cols)
        const dx = (col - (cols - 1) / 2) / (cols / 2)
        const dy = (row - (rows - 1) / 2) / (rows / 2)
        const dist = Math.hypot(dx * 0.85, dy)
        const opacity = Math.min(1, Math.max(0.12, 1 - dist * 0.75))
        return (
          <span key={i} className="relative min-h-[28px]" style={{ opacity }}>
            <span className="absolute inset-x-0 top-0 h-px bg-black/[0.055] dark:bg-white/[0.065]" />
            <span className="absolute inset-y-0 left-0 w-px bg-black/[0.055] dark:bg-white/[0.065]" />
          </span>
        )
      })}
    </div>
  )
}

export default function App() {
  const [darkMode, setDarkMode] = useState(false)
  const [activeTab, setActiveTab] = useState<TabKey>('basic')
  const [baseData, setBaseData] = useState<BaseAnalysisResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  const [excludeLaughJamo, setExcludeLaughJamo] = useState(true)
  const [excludeBots, setExcludeBots] = useState(true)
  const [excludeZeroSec, setExcludeZeroSec] = useState(true)
  const [selectedMe, setSelectedMe] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  const processBuffer = (buffer: ArrayBuffer, fileName: string) => {
    setLoading(true)
    setErrorMsg(null)
    setTimeout(() => {
      try {
        const text = decodeCsvBytes(buffer)
        const result = parseAndAnalyzeBase(text, fileName)
        setBaseData(result)
        const nonBotUsers = result.participants.filter((u) => !u.endsWith('봇'))
        setSelectedMe(nonBotUsers[0] ?? result.participants[0] ?? null)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'CSV 파싱 중 오류가 발생했습니다.')
      } finally {
        setLoading(false)
      }
    }, 20)
  }

  const handleFilePicked = async (file: File | undefined) => {
    if (!file) return
    const buf = await file.arrayBuffer()
    processBuffer(buf, file.name)
  }

  const handleLoadSampleCsv = async () => {
    setLoading(true)
    setErrorMsg(null)
    try {
      const res = await fetch('/api/sample-csv')
      if (!res.ok) {
        throw new Error('폴더 내 예시 CSV 파일을 찾을 수 없습니다. 직접 CSV 파일을 업로드해 주세요.')
      }
      const rawName = res.headers.get('X-Sample-Filename')
      const fileName = rawName ? decodeURIComponent(rawName) : 'KakaoTalk_Sample.csv'
      const buf = await res.arrayBuffer()
      processBuffer(buf, fileName)
    } catch (err) {
      setLoading(false)
      setErrorMsg(err instanceof Error ? err.message : '예시 파일 로드 실패')
    }
  }

  const handleDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) await handleFilePicked(file)
  }

  const wordData = useMemo(() => {
    if (!baseData) return null
    return analyzeWordsAndLaughs(baseData, excludeLaughJamo)
  }, [baseData, excludeLaughJamo])

  const replyData = useMemo(() => {
    if (!baseData) return null
    return analyzeReplySpeeds(baseData, excludeBots)
  }, [baseData, excludeBots])

  useEffect(() => {
    if (!replyData || replyData.userStats.length === 0) return
    const validNames = replyData.userStats.map((u) => u.user)
    if (!selectedMe || !validNames.includes(selectedMe)) {
      setSelectedMe(validNames[0])
    }
  }, [replyData, selectedMe])

  // Editorial monochrome & muted slate chart tokens
  const axisColor = darkMode ? '#8e8e93' : '#6e6e73'
  const gridColor = darkMode ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)'
  const primaryBar = darkMode ? '#d4d4d8' : '#27272a'
  const mutedBar = darkMode ? '#3f3f46' : '#cbd5e1'
  const peakAccent = darkMode ? '#93acc5' : '#1e3a5f'
  const lineStroke = darkMode ? '#d4d4d8' : '#27272a'

  const userBarColor = (idx: number) => {
    const lightScale = ['#18181b', '#3f4e5e', '#64748b', '#94a3b8', '#52525b', '#71717a']
    const darkScale = ['#f4f4f5', '#93acc5', '#a1a1aa', '#64748b', '#d4d4d8', '#71717a']
    const scale = darkMode ? darkScale : lightScale
    return scale[idx % scale.length]
  }

  const tooltipStyle = {
    backgroundColor: darkMode ? '#141417' : '#ffffff',
    borderColor: darkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.09)',
    borderRadius: '10px',
    color: darkMode ? '#f5f5f7' : '#111113',
    fontSize: '12px',
    boxShadow: '0 8px 24px rgba(0,0,0,0.08)',
  }

  return (
    <div className="min-h-dvh bg-[#f5f5f7] text-[#111113] transition-colors dark:bg-[#0b0b0d] dark:text-[#f5f5f7] lg:grid lg:h-dvh lg:grid-cols-[304px_minmax(0,1fr)] lg:gap-3 lg:p-3">
      {/* =========================================================
          사이드바 (Plain neutral architectural panel)
         ========================================================= */}
      <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-b border-black/[0.07] bg-white p-5 lg:rounded-2xl lg:border dark:border-white/[0.08] dark:bg-[#121215]">
        <div className="border-b border-black/[0.06] pb-4 dark:border-white/[0.07]">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-neutral-400 uppercase">
            Conversation Analytics
          </p>
          <h1 className="mt-1 text-[19px] font-semibold tracking-[-0.025em] text-neutral-900 dark:text-white">
            카카오톡 대화 분석기
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-neutral-500 dark:text-neutral-400">
            대화 내보내기 CSV 파일을 기반으로 참여자 비중, 활동 시간대, 주요 어휘, 답장 속도를 정량 분석합니다.
          </p>
        </div>

        {/* CSV 업로드 컨트롤 (Monochrome GlassButton, 48px row height, >= 8px gap) */}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col gap-2.5 rounded-2xl border p-3.5 transition-colors ${
            dragging
              ? 'border-neutral-900 bg-neutral-100 dark:border-white dark:bg-white/[0.06]'
              : 'border-black/[0.08] bg-[#fafafa] dark:border-white/[0.08] dark:bg-white/[0.02]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => handleFilePicked(e.target.files?.[0])}
          />
          <GlassButton
            size="lg"
            material="tinted"
            icon={UploadSvg}
            iconPosition="start"
            className="w-full bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
            onClick={() => fileInputRef.current?.click()}
          >
            CSV 파일 업로드
          </GlassButton>

          <GlassButton
            size="lg"
            material="tinted"
            icon={FileSvg}
            iconPosition="start"
            className="w-full border border-black/12 bg-white text-neutral-800 dark:border-white/15 dark:bg-neutral-800 dark:text-neutral-100"
            onClick={handleLoadSampleCsv}
          >
            예시 데이터 불러오기
          </GlassButton>

          <p className="text-center text-[11px] text-neutral-400">
            파일을 이 영역에 직접 끌어다 놓을 수 있습니다
          </p>
        </div>

        {loading && (
          <div className="rounded-xl border border-black/[0.08] bg-neutral-100 px-3.5 py-2.5 text-xs font-medium text-neutral-700 dark:border-white/[0.1] dark:bg-white/[0.05] dark:text-neutral-300">
            데이터를 분석하고 있습니다...
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-red-500/25 bg-red-500/[0.06] px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        {/* 업로드된 데이터 기본 정보 */}
        {baseData && (
          <div className="flex flex-col gap-3 rounded-xl border border-black/[0.07] bg-[#fafafa] p-3.5 text-xs dark:border-white/[0.08] dark:bg-white/[0.025]">
            <div className="text-[11px] font-semibold tracking-wide text-neutral-400 uppercase">
              Dataset Summary
            </div>
            <dl className="space-y-2 text-neutral-600 dark:text-neutral-300">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-neutral-400">파일명</dt>
                <dd className="truncate font-medium text-neutral-800 dark:text-neutral-100" title={baseData.fileName}>
                  {baseData.fileName}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-neutral-400">메시지 수</dt>
                <dd className="font-semibold tabular-nums text-neutral-900 dark:text-white">
                  {baseData.totalRows.toLocaleString()}개
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="shrink-0 text-neutral-400">대화 기간</dt>
                <dd className="text-right tabular-nums">
                  {baseData.periodStr}
                  <span className="ml-1 text-neutral-400">({baseData.durationDays.toLocaleString()}일)</span>
                </dd>
              </div>
            </dl>
            <div className="border-t border-black/[0.06] pt-2.5 dark:border-white/[0.06]">
              <div className="mb-1.5 text-neutral-400">
                참여자 ({baseData.participants.length}명)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {baseData.userStats.map((u) => (
                  <span
                    key={u.user}
                    className="inline-flex items-center rounded-md border border-black/[0.08] bg-white px-2 py-0.5 text-[11px] font-medium text-neutral-700 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-neutral-200"
                  >
                    {u.user}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 테마 스위치 */}
        <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] px-3.5 py-3 dark:border-white/[0.08] dark:bg-white/[0.025]">
          <Switch
            label="다크 테마"
            description="어두운 작업 환경으로 전환"
            checked={darkMode}
            onChange={setDarkMode}
            size="sm"
            color="#18181b"
          />
        </div>

        {/* 사용 안내 */}
        <div className="mt-auto rounded-xl border border-black/[0.06] bg-[#fafafa] p-3.5 text-xs leading-relaxed text-neutral-500 dark:border-white/[0.07] dark:bg-white/[0.02] dark:text-neutral-400">
          <div className="mb-1.5 font-semibold text-neutral-700 dark:text-neutral-200">사용 안내</div>
          <ol className="list-decimal space-y-1 pl-4">
            <li>카카오톡 채팅방 설정에서 대화 내용 내보내기(CSV)를 실행합니다.</li>
            <li>왼쪽 업로드 버튼으로 CSV 파일을 선택합니다.</li>
            <li>상단 탭을 전환하여 항목별 분석 지표를 확인합니다.</li>
          </ol>
        </div>
      </aside>

      {/* =========================================================
          메인 화면 (탭과 분석 결과만 표시)
         ========================================================= */}
      <main className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4 lg:rounded-2xl lg:border lg:border-black/[0.07] lg:bg-white lg:p-6 dark:lg:border-white/[0.08] dark:lg:bg-[#121215]">
        {!baseData ? (
          <div className="relative isolate flex min-h-[440px] flex-1 flex-col items-center justify-center overflow-hidden rounded-2xl border border-black/[0.06] bg-[#fafafa] p-8 text-center dark:border-white/[0.07] dark:bg-[#0e0e11]">
            <RuledGridBackdrop rows={9} />
            <GlassCard tint={0.78} className="flex max-w-md flex-col items-center gap-3 rounded-3xl p-8 text-center">
              <p className="text-[11px] font-semibold tracking-[0.14em] uppercase opacity-50">
                Ready to Analyze
              </p>
              <h2 className="text-lg font-semibold tracking-[-0.02em]">
                분석할 CSV 파일을 업로드해 주세요
              </h2>
              <p className="text-xs leading-relaxed opacity-65">
                Date, User, Message 칼럼이 포함된 카카오톡 대화 CSV 파일을 왼쪽 사이드바에서 선택하거나 예시 데이터를 불러오면 분석이 시작됩니다.
              </p>
            </GlassCard>
          </div>
        ) : (
          <>
            {/* 상단 탭 컨트롤 바 */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] pb-4 dark:border-white/[0.07]">
              <GlassTabs
                aria-label="대화 분석 카테고리"
                size="lg"
                value={activeTab}
                onValueChange={setActiveTab}
                options={TAB_OPTIONS}
              />
              <div className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                {baseData.periodStr} · {baseData.totalRows.toLocaleString()}건
              </div>
            </div>

            {/* =========================================================
                탭 1. 기본 통계
               ========================================================= */}
            {activeTab === 'basic' && (
              <div className="flex flex-col gap-6">
                {/* 4개 KPI GlassCard (세밀한 아키텍처 그리드 위 유리 굴절) */}
                <div className="relative isolate grid grid-cols-1 gap-3.5 overflow-hidden rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 sm:grid-cols-2 xl:grid-cols-4 dark:border-white/[0.07] dark:bg-[#0e0e11]">
                  <RuledGridBackdrop rows={5} />

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">전체 메시지 수</span>
                    <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                      <GlassCounter value={baseData.totalRows} locales="ko-KR" />
                      <span className="ml-1 text-sm font-medium opacity-60">개</span>
                    </div>
                    <span className="mt-2.5 text-[11px] opacity-55">
                      유효 대화 {baseData.validUserMessages.toLocaleString()}개
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">대화 기간</span>
                    <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                      <GlassCounter value={baseData.durationDays} locales="ko-KR" />
                      <span className="ml-1 text-sm font-medium opacity-60">일</span>
                    </div>
                    <span className="mt-2.5 text-[11px] tabular-nums opacity-55">{baseData.periodStr}</span>
                  </GlassCard>

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">일평균 메시지 수</span>
                    <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                      {baseData.dailyAvgMsgs.toLocaleString()}
                      <span className="ml-1 text-sm font-medium opacity-60">개/일</span>
                    </div>
                    <span className="mt-2.5 text-[11px] opacity-55">
                      실제 대화일({baseData.activeDays.toLocaleString()}일) 평균 {baseData.activeDailyAvg}개
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">평균 메시지 길이</span>
                    <div className="mt-2.5 text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
                      {baseData.overallAvgLen.toLocaleString()}
                      <span className="ml-1 text-sm font-medium opacity-60">자</span>
                    </div>
                    <span className="mt-2.5 text-[11px] opacity-55">
                      참여자 {baseData.participants.length}명 · 총 {baseData.totalCharsAll.toLocaleString()}자
                    </span>
                  </GlassCard>
                </div>

                {/* 참여자별 통계 카드 */}
                <section className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-sm font-semibold tracking-[-0.01em]">참여자별 요약</h3>
                    {baseData.systemMessageCount > 0 && (
                      <span className="text-xs text-neutral-400">
                        시스템 및 삭제 메시지 {baseData.systemMessageCount.toLocaleString()}건 제외
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {baseData.userStats.map((u, idx) => {
                      const barTone = userBarColor(idx)
                      return (
                        <div
                          key={u.user}
                          className="flex flex-col justify-between rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]"
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold">{u.user}</span>
                              <span className="rounded bg-black/[0.05] px-2 py-0.5 font-mono text-[11px] font-medium text-neutral-500 dark:bg-white/[0.08] dark:text-neutral-400">
                                {String(u.rank).padStart(2, '0')}
                              </span>
                            </div>
                            <div className="mt-2 text-2xl font-semibold tracking-[-0.025em] tabular-nums">
                              {u.msgCount.toLocaleString()}
                              <span className="ml-0.5 text-sm font-normal text-neutral-500">개</span>
                              <span className="ml-2 text-xs font-medium text-neutral-400">
                                {u.sharePct}%
                              </span>
                            </div>
                            <div className="mt-2.5 mb-3.5 h-1 w-full overflow-hidden rounded-full bg-black/[0.07] dark:bg-white/[0.08]">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.min(100, u.sharePct)}%`, backgroundColor: barTone }}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-lg border border-black/[0.05] bg-white p-2.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
                              <div className="text-[11px] text-neutral-400">총 글자수</div>
                              <div className="mt-0.5 font-semibold tabular-nums">{u.totalChars.toLocaleString()}자</div>
                            </div>
                            <div className="rounded-lg border border-black/[0.05] bg-white p-2.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
                              <div className="text-[11px] text-neutral-400">평균 길이</div>
                              <div className="mt-0.5 font-semibold tabular-nums">{u.avgLen}자</div>
                            </div>
                            <div className="rounded-lg border border-black/[0.05] bg-white p-2.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
                              <div className="text-[11px] text-neutral-400">일평균 대화</div>
                              <div className="mt-0.5 font-semibold tabular-nums">{u.dailyAvg}개/일</div>
                            </div>
                            <div className="rounded-lg border border-black/[0.05] bg-white p-2.5 dark:border-white/[0.05] dark:bg-white/[0.02]">
                              <div className="text-[11px] text-neutral-400">최장 메시지</div>
                              <div className="mt-0.5 font-semibold tabular-nums">{u.maxLen.toLocaleString()}자</div>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>

                {/* 참여자별 비교 차트 3종 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      참여자별 메시지 개수
                    </h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={baseData.userStats}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}개`, '메시지 개수']}
                          />
                          <Bar dataKey="msgCount" radius={[5, 5, 0, 0]}>
                            {baseData.userStats.map((u, i) => (
                              <Cell key={u.user} fill={userBarColor(i)} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      참여자별 총 글자수
                    </h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...baseData.userStats].sort((a, b) => b.totalChars - a.totalChars)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}자`, '총 글자수']}
                          />
                          <Bar dataKey="totalChars" radius={[5, 5, 0, 0]}>
                            {[...baseData.userStats]
                              .sort((a, b) => b.totalChars - a.totalChars)
                              .map((u, i) => (
                                <Cell key={u.user} fill={userBarColor(i)} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      참여자별 평균 메시지 길이
                    </h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...baseData.userStats].sort((a, b) => b.avgLen - a.avgLen)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val) => [`${Number(val ?? 0)}자`, '평균 길이']}
                          />
                          <ReferenceLine y={baseData.overallAvgLen} stroke={axisColor} strokeDasharray="3 3" />
                          <Bar dataKey="avgLen" radius={[5, 5, 0, 0]}>
                            {[...baseData.userStats]
                              .sort((a, b) => b.avgLen - a.avgLen)
                              .map((u, i) => (
                                <Cell key={u.user} fill={userBarColor(i)} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 가장 긴 메시지 기록 */}
                {baseData.longestInfo && (
                  <section className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                        최장 메시지 기록
                      </h4>
                      <div className="flex flex-wrap gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span className="rounded-md border border-black/[0.08] bg-white px-2.5 py-0.5 font-medium text-neutral-800 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-neutral-200">
                          {baseData.longestInfo.user}
                        </span>
                        <span className="rounded-md border border-black/[0.08] bg-white px-2.5 py-0.5 tabular-nums dark:border-white/[0.1] dark:bg-white/[0.04]">
                          {baseData.longestInfo.length.toLocaleString()}자
                        </span>
                        <span className="rounded-md border border-black/[0.08] bg-white px-2.5 py-0.5 font-mono dark:border-white/[0.1] dark:bg-white/[0.04]">
                          {baseData.longestInfo.date}
                        </span>
                      </div>
                    </div>
                    <pre className="max-h-56 overflow-y-auto rounded-lg border border-black/[0.06] bg-white p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-neutral-700 dark:border-white/[0.06] dark:bg-[#0b0b0d] dark:text-neutral-300">
                      {baseData.longestInfo.message}
                    </pre>
                  </section>
                )}

                {/* 원본 데이터 미리보기 (처음 10개 행) */}
                <section className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                  <h4 className="mb-3 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    원본 데이터 미리보기 (처음 10개 행)
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-black/[0.08] text-neutral-400 dark:border-white/[0.08]">
                          <th className="py-2 pr-3 font-medium">#</th>
                          <th className="py-2 pr-4 font-medium">Date</th>
                          <th className="py-2 pr-4 font-medium">User</th>
                          <th className="py-2 font-medium">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                        {baseData.previewRows.map((r, i) => (
                          <tr key={i}>
                            <td className="py-2 pr-3 font-mono text-neutral-400">{i + 1}</td>
                            <td className="py-2 pr-4 whitespace-nowrap font-mono text-neutral-500">{r.Date}</td>
                            <td className="py-2 pr-4 whitespace-nowrap font-medium">{r.User || '-'}</td>
                            <td className="max-w-xl truncate py-2 text-neutral-600 dark:text-neutral-300">{r.Message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* =========================================================
                탭 2. 시간 분석
               ========================================================= */}
            {activeTab === 'time' && baseData.timeSummary && (
              <div className="flex flex-col gap-6">
                <div className="relative isolate grid grid-cols-1 gap-3.5 overflow-hidden rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 md:grid-cols-3 dark:border-white/[0.07] dark:bg-[#0e0e11]">
                  <RuledGridBackdrop rows={5} />

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">최다 대화 시간대</span>
                    <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
                      {baseData.timeSummary.peakHourLabel}{' '}
                      <span className="text-xs font-normal opacity-60">
                        ({baseData.timeSummary.peakHourRange})
                      </span>
                    </div>
                    <span className="mt-2 text-[11px] tabular-nums opacity-55">
                      {baseData.timeSummary.peakHourCount.toLocaleString()}개 (
                      {baseData.timeSummary.peakHourPct}%)
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">최다 대화 요일</span>
                    <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
                      {baseData.timeSummary.peakWeekday}
                    </div>
                    <span className="mt-2 text-[11px] tabular-nums opacity-55">
                      {baseData.timeSummary.peakWeekdayCount.toLocaleString()}개 (
                      {baseData.timeSummary.peakWeekdayPct}%)
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.82} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-medium opacity-60">최다 대화 월</span>
                    <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">
                      {baseData.timeSummary.peakMonthKo}
                    </div>
                    <span className="mt-2 text-[11px] tabular-nums opacity-55">
                      {baseData.timeSummary.peakMonthCount.toLocaleString()}개
                    </span>
                  </GlassCard>
                </div>

                {/* 시간대별 0~23시 막대그래프 (베이스는 무채색 슬레이트, 피크 시간대만 단일 강조) */}
                <section className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                  <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                    시간대별 메시지 분포 (0시 ~ 23시)
                  </h4>
                  <div className="h-68">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={baseData.hourly}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="label" stroke={axisColor} fontSize={11} interval={0} tickLine={false} axisLine={false} />
                        <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          cursor={{ fill: gridColor }}
                          formatter={(val, _name, item) => [
                            `${Number(val ?? 0).toLocaleString()}개 (${item.payload.sharePct}%)`,
                            item.payload.range,
                          ]}
                        />
                        <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                          {baseData.hourly.map((h) => (
                            <Cell key={h.hour} fill={h.isPeak ? peakAccent : mutedBar} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* 요일별(월~일) & 월별 추이 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_1.4fr]">
                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      요일별 메시지 분포 (월 ~ 일)
                    </h4>
                    <div className="h-68">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={baseData.weekdays}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="weekday" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}개 (${item.payload.sharePct}%)`,
                              '메시지 수',
                            ]}
                          />
                          <Bar dataKey="count" radius={[5, 5, 0, 0]}>
                            {baseData.weekdays.map((w) => (
                              <Cell key={w.weekday} fill={w.isPeak ? peakAccent : mutedBar} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      월별 메시지 추이
                    </h4>
                    <div className="h-68">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={baseData.monthly}>
                          <defs>
                            <linearGradient id="monthFillNeutral" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor={lineStroke} stopOpacity={0.16} />
                              <stop offset="95%" stopColor={lineStroke} stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="month" stroke={axisColor} fontSize={11} minTickGap={24} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            labelFormatter={(_l, payload) => payload?.[0]?.payload?.monthKo ?? ''}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}개`, '월간 메시지']}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            stroke={lineStroke}
                            strokeWidth={1.8}
                            fill="url(#monthFillNeutral)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 시간대별 차트 해석 */}
                <section className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 text-xs leading-relaxed dark:border-white/[0.08] dark:bg-white/[0.025]">
                  <h4 className="mb-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    시간대별 패턴 해석
                  </h4>
                  <ul className="list-disc space-y-1.5 pl-4 text-neutral-600 dark:text-neutral-300">
                    <li>
                      <b>시간대 집중도</b>: 일과 시간대(09~17시)에 전체 대화의{' '}
                      <b>{baseData.timeSummary.worktimePct}%</b>가 집중되어 있습니다. 오후(12~17시){' '}
                      <b>{baseData.timeSummary.afternoonPct}%</b> · 오전(06~11시){' '}
                      <b>{baseData.timeSummary.morningPct}%</b> · 저녁/밤(18~23시){' '}
                      <b>{baseData.timeSummary.eveningPct}%</b> · 새벽(00~05시){' '}
                      <b>{baseData.timeSummary.dawnPct}%</b> 순이며,{' '}
                      <b>{baseData.timeSummary.peakHourLabel}</b>에 가장 활발합니다.
                    </li>
                    <li>
                      <b>요일 비중</b>: 평일(월~금) 비중이 <b>{baseData.timeSummary.weekdayPct}%</b>, 주말 비중이{' '}
                      <b>{baseData.timeSummary.weekendPct}%</b>로 평일 일평균 대화량이 주말의 약{' '}
                      <b>{baseData.timeSummary.weekdayVsWeekendRatio}배</b>입니다. 최다 대화 요일은{' '}
                      <b>{baseData.timeSummary.peakWeekday}</b>입니다.
                    </li>
                    <li>
                      <b>월별 흐름</b>: 총 <b>{baseData.timeSummary.totalMonths}개월</b> 동안 월평균 약{' '}
                      <b>{baseData.timeSummary.monthlyAvg.toLocaleString()}개</b>의 대화가 기록되었으며,{' '}
                      <b>{baseData.timeSummary.peakMonthKo}</b>에{' '}
                      <b>{baseData.timeSummary.peakMonthCount.toLocaleString()}개</b>로 최고치를 나타냈습니다.
                    </li>
                  </ul>
                </section>
              </div>
            )}

            {/* =========================================================
                탭 3. 단어 분석
               ========================================================= */}
            {activeTab === 'word' && wordData && (
              <div className="flex flex-col gap-6">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-black/[0.07] bg-[#fafafa] px-4 py-3 dark:border-white/[0.08] dark:bg-white/[0.025]">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    제외 기준: 1글자 단어 · 시스템 메시지(사진, 이모티콘, 동영상, 보이스톡 등) · URL 링크 · 숫자만 있는 메시지
                  </div>
                  <Switch
                    label="ㅋㅋ·ㅎㅎ·ㅠㅠ 단순 자모 제외"
                    checked={excludeLaughJamo}
                    onChange={setExcludeLaughJamo}
                    size="sm"
                    color="#18181b"
                  />
                </div>

                {/* 전체 TOP 20 & 한글 워드클라우드 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1.05fr_1fr]">
                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      전체 메시지 자주 쓰는 단어 TOP 20
                    </h4>
                    <div className="h-[470px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={wordData.topOverall} layout="vertical" margin={{ left: 16, right: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                          <XAxis type="number" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <YAxis type="category" dataKey="word" stroke={axisColor} fontSize={12} width={68} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}회`, '사용 횟수']}
                          />
                          <Bar dataKey="count" fill={primaryBar} radius={[0, 4, 4, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                        전체 대화 워드클라우드
                      </h4>
                      <span className="text-[11px] tabular-nums text-neutral-400">
                        추출 단어 {wordData.totalTokens.toLocaleString()}개
                      </span>
                    </div>
                    <KoreanWordCloud items={wordData.wordCloudItems} darkMode={darkMode} />
                  </div>
                </section>

                {/* 참여자별 TOP 10 */}
                <section className="flex flex-col gap-3">
                  <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                    참여자별 자주 쓰는 단어 TOP 10
                  </h4>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {baseData.participants
                      .filter((u) => (wordData.userTop10[u]?.length ?? 0) > 0)
                      .map((u, idx) => (
                        <div
                          key={u}
                          className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]"
                        >
                          <h5 className="mb-2 text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                            {u} — 상위 10개 단어
                          </h5>
                          <div className="h-60">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart
                                data={wordData.userTop10[u]}
                                layout="vertical"
                                margin={{ left: 10, right: 16 }}
                              >
                                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                                <XAxis type="number" stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                                <YAxis type="category" dataKey="word" stroke={axisColor} fontSize={12} width={64} tickLine={false} axisLine={false} />
                                <Tooltip
                                  contentStyle={tooltipStyle}
                                  cursor={{ fill: gridColor }}
                                  formatter={(val) => [`${Number(val ?? 0).toLocaleString()}회`, u]}
                                />
                                <Bar dataKey="count" fill={userBarColor(idx)} radius={[0, 4, 4, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      ))}
                  </div>
                </section>

                {/* 'ㅋ' vs 'ㅎ' 포함 메시지 횟수 비교 */}
                <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      &lsquo;ㅋ&rsquo; 포함 메시지 횟수 비교
                    </h4>
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...wordData.laughStats].sort((a, b) => b.kCount - a.kCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (본인 대사 중 ${item.payload.kPct}%)`,
                              "'ㅋ' 포함",
                            ]}
                          />
                          <Bar dataKey="kCount" radius={[5, 5, 0, 0]}>
                            {[...wordData.laughStats]
                              .sort((a, b) => b.kCount - a.kCount)
                              .map((s, i) => (
                                <Cell key={s.user} fill={userBarColor(i)} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      &lsquo;ㅎ&rsquo; 포함 메시지 횟수 비교
                    </h4>
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...wordData.laughStats].sort((a, b) => b.hCount - a.hCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (본인 대사 중 ${item.payload.hPct}%)`,
                              "'ㅎ' 포함",
                            ]}
                          />
                          <Bar dataKey="hCount" radius={[5, 5, 0, 0]}>
                            {[...wordData.laughStats]
                              .sort((a, b) => b.hCount - a.hCount)
                              .map((s, i) => (
                                <Cell key={s.user} fill={userBarColor(i)} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* =========================================================
                탭 4. 답장 속도
               ========================================================= */}
            {activeTab === 'reply' && replyData && (
              <div className="flex flex-col gap-6">
                <div className="relative isolate flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 dark:border-white/[0.07] dark:bg-[#0e0e11]">
                  <RuledGridBackdrop rows={4} />
                  <GlassSelect
                    label="기준 참여자('나') 선택"
                    placeholder="참여자 선택"
                    value={selectedMe}
                    onValueChange={setSelectedMe}
                    options={replyData.userStats.map((u) => ({
                      value: u.user,
                      label: `${u.user} (평균 ${u.avgLabel})`,
                    }))}
                  />
                  <div className="flex flex-col items-end gap-2">
                    {baseData.detectedBots.length > 0 && (
                      <Switch
                        label="자동 응답 봇(뉴스봇 등) 제외"
                        checked={excludeBots}
                        onChange={setExcludeBots}
                        size="sm"
                        color="#18181b"
                      />
                    )}
                    <span className="text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
                      유효 답장 {replyData.validReplies.toLocaleString()}건 · 연속 메시지{' '}
                      {replyData.consecutiveExcluded.toLocaleString()}건 및 6시간 이상 공백{' '}
                      {replyData.newConvExcluded.toLocaleString()}건 제외
                    </span>
                  </div>
                </div>

                {/* 선택한 '나'의 답장 속도 요약 GlassCard */}
                {(() => {
                  const meStat =
                    replyData.userStats.find((u) => u.user === selectedMe) ?? replyData.userStats[0]
                  if (!meStat) return null
                  return (
                    <div className="relative isolate flex flex-col gap-3 overflow-hidden rounded-2xl border border-black/[0.06] bg-[#fafafa] p-4 dark:border-white/[0.07] dark:bg-[#0e0e11]">
                      <RuledGridBackdrop rows={5} />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <GlassCard tint={0.82} className="rounded-2xl p-4">
                          <span className="text-xs font-medium opacity-60">
                            {meStat.user} 평균 답장 시간
                          </span>
                          <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{meStat.avgLabel}</div>
                          <span className="mt-1 block text-[11px] opacity-55">상대방 메시지 이후 평균</span>
                        </GlassCard>

                        <GlassCard tint={0.82} className="rounded-2xl p-4">
                          <span className="text-xs font-medium opacity-60">중앙값 답장 시간</span>
                          <div className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{meStat.medianLabel}</div>
                          <span className="mt-1 block text-[11px] opacity-55">실시간 대화 시 체감 속도</span>
                        </GlassCard>

                        <GlassCard tint={0.82} className="rounded-2xl p-4">
                          <span className="text-xs font-medium opacity-60">유효 답장 횟수</span>
                          <div className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">
                            {meStat.replyCount.toLocaleString()}회
                          </div>
                          <span className="mt-1 block text-[11px] opacity-55">6시간 이내 답장 기준</span>
                        </GlassCard>

                        <GlassCard tint={0.82} className="rounded-2xl p-4">
                          <span className="text-xs font-medium opacity-60">1시간 이상 지연 답장</span>
                          <div className="mt-2 text-2xl font-semibold tracking-[-0.02em] tabular-nums">
                            {meStat.over1hCount.toLocaleString()}회{' '}
                            <span className="text-xs font-normal opacity-60">({meStat.over1hPct}%)</span>
                          </div>
                          <span className="mt-1 block text-[11px] opacity-55">1시간~6시간 미답장 카운트</span>
                        </GlassCard>
                      </div>

                      {meStat.byPartner.length > 0 && (
                        <div className="px-1 text-xs text-neutral-500 dark:text-neutral-400">
                          <b className="text-neutral-700 dark:text-neutral-200">
                            상대방별 {meStat.user} 평균 답장 시간:
                          </b>{' '}
                          {meStat.byPartner
                            .map((p) => `${p.partner} 메시지 후 ${p.avgLabel} (${p.count.toLocaleString()}회)`)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* 참여자별 평균 답장 시간 비교 & 미답장 지연 횟수 차트 */}
                <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      참여자별 평균 답장 시간 비교 (분, 낮을수록 빠름)
                    </h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={replyData.userStats}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(_val, _n, item) => [
                              `${item.payload.avgLabel} (중앙값 ${item.payload.medianLabel})`,
                              '평균 답장 속도',
                            ]}
                          />
                          <Bar dataKey="avgMin" radius={[5, 5, 0, 0]}>
                            {replyData.userStats.map((u, i) => (
                              <Cell key={u.user} fill={userBarColor(i)} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                    <h4 className="mb-3 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                      1시간 이상 읽고 답장하지 않은 횟수
                    </h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...replyData.userStats].sort((a, b) => b.over1hCount - a.over1hCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} tickLine={false} axisLine={false} />
                          <YAxis stroke={axisColor} fontSize={11} tickLine={false} axisLine={false} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            cursor={{ fill: gridColor }}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (${item.payload.over1hPct}%)`,
                              '1시간 이상 지연',
                            ]}
                          />
                          <Bar dataKey="over1hCount" radius={[5, 5, 0, 0]}>
                            {[...replyData.userStats]
                              .sort((a, b) => b.over1hCount - a.over1hCount)
                              .map((u, i) => (
                                <Cell key={u.user} fill={userBarColor(i)} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 가장 빠른 답장 TOP 5 */}
                <section className="rounded-xl border border-black/[0.07] bg-[#fafafa] p-4 dark:border-white/[0.08] dark:bg-white/[0.025]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
                      가장 빠른 답장 TOP 5
                    </h4>
                    <Switch
                      label="0초(동시 전송) 제외하고 1초 이상만 표시"
                      checked={excludeZeroSec}
                      onChange={setExcludeZeroSec}
                      size="sm"
                      color="#18181b"
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-black/[0.08] text-neutral-400 dark:border-white/[0.08]">
                          <th className="py-2 pr-3 font-medium">순위</th>
                          <th className="py-2 pr-4 font-medium">소요 시간</th>
                          <th className="py-2 pr-4 font-medium">답장한 사람</th>
                          <th className="py-2 pr-4 font-medium">답장 내용</th>
                          <th className="py-2 pr-4 font-medium">이전 발신자</th>
                          <th className="py-2 pr-4 font-medium">이전 메시지</th>
                          <th className="py-2 font-medium">시각</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.05]">
                        {(() => {
                          const pool = excludeZeroSec
                            ? replyData.events.filter((e) => e.diffSec > 0)
                            : replyData.events
                          const top5 = [...(pool.length > 0 ? pool : replyData.events)]
                            .sort((a, b) => a.diffSec - b.diffSec || a.ts - b.ts)
                            .slice(0, 5)
                          return top5.map((ev, idx) => (
                            <tr key={`${ev.ts}-${idx}`}>
                              <td className="py-2 pr-3 font-mono text-neutral-400">
                                {String(idx + 1).padStart(2, '0')}
                              </td>
                              <td className="py-2 pr-4 whitespace-nowrap font-semibold tabular-nums text-neutral-900 dark:text-white">
                                {ev.diffSec === 0 ? '0초 (1초 미만)' : formatDurationKo(ev.diffSec)}
                              </td>
                              <td className="py-2 pr-4 whitespace-nowrap font-medium">{ev.user}</td>
                              <td className="max-w-xs truncate py-2 pr-4 text-neutral-700 dark:text-neutral-300">
                                {ev.message}
                              </td>
                              <td className="py-2 pr-4 whitespace-nowrap text-neutral-500">{ev.prevUser}</td>
                              <td className="max-w-xs truncate py-2 pr-4 text-neutral-400">{ev.prevMsg}</td>
                              <td className="py-2 whitespace-nowrap font-mono text-neutral-400">{ev.dateStr}</td>
                            </tr>
                          ))
                        })()}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
