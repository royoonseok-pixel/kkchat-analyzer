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
  { value: 'basic' as const, label: '📊 기본 통계' },
  { value: 'time' as const, label: '⏰ 시간 분석' },
  { value: 'word' as const, label: '🔤 단어 분석' },
  { value: 'reply' as const, label: '⚡ 답장 속도' },
]

const UploadSvg = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
)

const SparkleSvg = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3z" />
  </svg>
)

/**
 * Rich colorful DOM backdrop behind GlassCard rows so WebGL2 clear glass has vivid shapes to refract.
 * Uses plain DOM elements and radial/solid backgrounds (no CSS filter/::before) per Liquid Glass rules.
 */
function AmbientBackdrop({ variant = 'blue' }: { variant?: 'blue' | 'violet' | 'emerald' }) {
  const palettes = {
    blue: ['#22d3ee', '#3b82f6', '#a855f7', '#f59e0b'],
    violet: ['#a855f7', '#ec4899', '#3b82f6', '#10b981'],
    emerald: ['#10b981', '#06b6d4', '#f59e0b', '#6366f1'],
  }
  const [c1, c2, c3, c4] = palettes[variant]
  return (
    <>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-20 overflow-hidden rounded-3xl">
        <span
          className="absolute -top-20 -left-12 size-64 rounded-full opacity-80"
          style={{ background: `radial-gradient(circle, ${c1} 0%, transparent 72%)` }}
        />
        <span
          className="absolute -top-24 left-1/3 size-72 rounded-full opacity-75"
          style={{ background: `radial-gradient(circle, ${c2} 0%, transparent 72%)` }}
        />
        <span
          className="absolute -right-12 -bottom-20 size-72 rounded-full opacity-75"
          style={{ background: `radial-gradient(circle, ${c3} 0%, transparent 72%)` }}
        />
        <span
          className="absolute -bottom-24 left-1/4 size-64 rounded-full opacity-70"
          style={{ background: `radial-gradient(circle, ${c4} 0%, transparent 72%)` }}
        />
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-3xl bg-white/35 dark:bg-[#070b19]/50" />
    </>
  )
}

export default function App() {
  const [darkMode, setDarkMode] = useState(true)
  const [activeTab, setActiveTab] = useState<TabKey>('basic')
  const [baseData, setBaseData] = useState<BaseAnalysisResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)

  // Interactive options controlled by Liquid Glass controls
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

  const axisColor = darkMode ? '#94a3b8' : '#475569'
  const gridColor = darkMode ? 'rgba(148,163,184,0.16)' : 'rgba(100,116,139,0.18)'
  const tooltipStyle = {
    backgroundColor: darkMode ? '#0f172a' : '#ffffff',
    borderColor: darkMode ? 'rgba(255,255,255,0.15)' : 'rgba(15,23,42,0.12)',
    borderRadius: '14px',
    color: darkMode ? '#f8fafc' : '#0f172a',
    fontSize: '13px',
  }

  return (
    <div className="min-h-dvh bg-slate-100 text-slate-900 transition-colors dark:bg-[#070b19] dark:text-slate-100 lg:grid lg:h-dvh lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-3 lg:p-3">
      {/* =========================================================
          왼쪽 사이드바 (Plain panel per Liquid Glass layout rules)
         ========================================================= */}
      <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-b border-black/10 bg-white/80 p-4 lg:rounded-2xl lg:border dark:border-white/10 dark:bg-white/[0.04]">
        <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-400/20 via-blue-500/10 to-violet-500/15 p-4">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-extrabold tracking-tight">💬 카카오톡 대화 분석기</h1>
            <span className="rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-bold text-blue-600 dark:text-blue-300">
              Liquid Glass
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            카카오톡 대화 내보내기(CSV) 파일을 업로드해 참여자 통계, 시간대 패턴, 자주 쓰는 단어, 답장 속도를 분석합니다.
          </p>
        </div>

        {/* CSV 업로드 영역 (48px GlassButton controls, >= 8px gap) */}
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col gap-2.5 rounded-2xl border border-dashed p-3.5 transition-colors ${
            dragging
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-slate-300 bg-slate-50/60 dark:border-white/15 dark:bg-white/[0.02]'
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
            className="w-full bg-blue-600 text-white"
            onClick={() => fileInputRef.current?.click()}
          >
            CSV 파일 업로드
          </GlassButton>

          <GlassButton
            size="lg"
            material="tinted"
            icon={SparkleSvg}
            iconPosition="start"
            className="w-full bg-amber-400 text-neutral-950"
            onClick={handleLoadSampleCsv}
          >
            폴더 내 예시 CSV 불러오기
          </GlassButton>

          <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
            또는 이곳에 CSV 파일을 직접 끌어다 놓으세요
          </p>
        </div>

        {loading && (
          <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-3.5 py-2.5 text-xs font-medium text-blue-600 dark:text-blue-300">
            대화 데이터를 분석하고 있습니다...
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-600 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* 업로드된 파일 기본 정보 표시 (메시지 수, 참여자 이름, 기간) */}
        {baseData && (
          <div className="flex flex-col gap-2.5 rounded-2xl border border-black/10 bg-slate-100/80 p-3.5 text-xs dark:border-white/10 dark:bg-white/[0.04]">
            <div className="font-bold text-slate-800 dark:text-slate-100">📌 업로드된 대화 정보</div>
            <div className="space-y-1.5 text-slate-600 dark:text-slate-300">
              <div className="truncate" title={baseData.fileName}>
                📄 <span className="font-semibold">파일</span>: {baseData.fileName}
              </div>
              <div>
                💬 <span className="font-semibold">메시지 수</span>:{' '}
                <span className="font-bold text-blue-600 dark:text-blue-400">
                  {baseData.totalRows.toLocaleString()}개
                </span>
              </div>
              <div>
                🗓️ <span className="font-semibold">대화 기간</span>: {baseData.periodStr} (
                {baseData.durationDays.toLocaleString()}일)
              </div>
            </div>
            <div>
              <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
                👥 참여자 ({baseData.participants.length}명)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {baseData.userStats.map((u) => (
                  <span
                    key={u.user}
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: `${u.color}22`,
                      border: `1px solid ${u.color}66`,
                      color: darkMode ? '#f8fafc' : '#0f172a',
                    }}
                  >
                    <span className="size-1.5 rounded-full" style={{ backgroundColor: u.color }} />
                    {u.user}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* 테마 토글 (Liquid Glass Switch) */}
        <div className="rounded-2xl border border-black/10 bg-slate-100/60 px-3.5 py-3 dark:border-white/10 dark:bg-white/[0.03]">
          <Switch
            label="다크 모드"
            description="유리 굴절이 돋보이는 어두운 배경"
            checked={darkMode}
            onChange={setDarkMode}
            size="sm"
          />
        </div>

        {/* 사용 방법 안내 텍스트 */}
        <div className="mt-auto rounded-2xl border border-black/10 bg-slate-100/60 p-3.5 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
          <div className="mb-1.5 font-bold text-slate-800 dark:text-slate-200">📖 사용 방법 안내</div>
          <ol className="list-decimal space-y-1 pl-4">
            <li>카카오톡 채팅방 메뉴(≡) → 설정 → 대화 내용 내보내기(CSV)로 저장합니다.</li>
            <li>왼쪽 업로드 버튼을 눌러 CSV 파일을 선택하거나 끌어다 놓습니다.</li>
            <li>우측 상단 Liquid Glass 탭 렌즈를 드래그하거나 클릭해 4가지 분석 결과를 확인합니다.</li>
          </ol>
        </div>
      </aside>

      {/* =========================================================
          메인 화면 (탭과 분석 결과만 표시)
         ========================================================= */}
      <main className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4 lg:rounded-2xl lg:border lg:border-black/10 lg:bg-white/60 lg:p-5 dark:lg:border-white/10 dark:lg:bg-white/[0.02]">
        {!baseData ? (
          <div className="relative isolate flex min-h-[420px] flex-1 flex-col items-center justify-center overflow-hidden rounded-3xl p-8 text-center">
            <AmbientBackdrop variant="blue" />
            <GlassCard tint={0.55} className="flex max-w-md flex-col items-center gap-4 p-7 text-center">
              <div className="text-4xl">💬</div>
              <h2 className="text-xl font-bold tracking-tight">
                왼쪽 사이드바에서 CSV 파일을 업로드해 주세요
              </h2>
              <p className="text-sm opacity-80">
                Date, User, Message 칼럼이 포함된 카카오톡 CSV 파일을 선택하거나 &ldquo;폴더 내 예시 CSV 불러오기&rdquo; 버튼을 누르면 즉시 분석이 시작됩니다.
              </p>
            </GlassCard>
          </div>
        ) : (
          <>
            {/* 상단 48px 컨트롤 바 — 진짜 WebGL2 슬라이딩 렌즈 GlassTabs */}
            <div className="relative isolate flex flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl px-4 py-3">
              <AmbientBackdrop variant="blue" />
              <GlassTabs
                aria-label="대화 분석 카테고리"
                size="lg"
                value={activeTab}
                onValueChange={setActiveTab}
                options={TAB_OPTIONS}
              />
              <span className="text-xs font-medium opacity-75">
                {baseData.periodStr} · 총 {baseData.totalRows.toLocaleString()}건
              </span>
            </div>

            {/* =========================================================
                탭 1. 📊 기본 통계 (대시보드 스타일)
               ========================================================= */}
            {activeTab === 'basic' && (
              <div className="flex flex-col gap-5">
                {/* 4개 WebGL2 GlassCard KPI 메트릭 (배경 컬러 오브를 실제로 굴절) */}
                <div className="relative isolate grid grid-cols-1 gap-3.5 overflow-hidden rounded-3xl p-4 sm:grid-cols-2 xl:grid-cols-4">
                  <AmbientBackdrop variant="blue" />

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">💬 전체 메시지 수</span>
                    <div className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums">
                      <GlassCounter value={baseData.totalRows} locales="ko-KR" />
                      <span className="ml-1 text-base font-semibold opacity-75">개</span>
                    </div>
                    <span className="mt-2 text-xs opacity-70">
                      유효 참여자 대화 {baseData.validUserMessages.toLocaleString()}개
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">🗓️ 대화 기간</span>
                    <div className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums">
                      <GlassCounter value={baseData.durationDays} locales="ko-KR" />
                      <span className="ml-1 text-base font-semibold opacity-75">일</span>
                    </div>
                    <span className="mt-2 text-xs opacity-70">{baseData.periodStr}</span>
                  </GlassCard>

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">📆 일평균 메시지 수</span>
                    <div className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums">
                      {baseData.dailyAvgMsgs.toLocaleString()}
                      <span className="ml-1 text-base font-semibold opacity-75">개/일</span>
                    </div>
                    <span className="mt-2 text-xs opacity-70">
                      실제 대화일({baseData.activeDays.toLocaleString()}일) 평균 {baseData.activeDailyAvg}개
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">📏 평균 메시지 길이</span>
                    <div className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums">
                      {baseData.overallAvgLen.toLocaleString()}
                      <span className="ml-1 text-base font-semibold opacity-75">자</span>
                    </div>
                    <span className="mt-2 text-xs opacity-70">
                      참여자 {baseData.participants.length}명 · 총 {baseData.totalCharsAll.toLocaleString()}자
                    </span>
                  </GlassCard>
                </div>

                {/* 참여자별 프로필 대시보드 카드 */}
                <section className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between">
                    <h3 className="text-base font-bold">👥 참여자별 통계 카드</h3>
                    {baseData.systemMessageCount > 0 && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        ※ 시스템/삭제 메시지 {baseData.systemMessageCount.toLocaleString()}건 제외
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    {baseData.userStats.map((u) => {
                      const medal =
                        u.rank === 1 ? '🥇 1위' : u.rank === 2 ? '🥈 2위' : u.rank === 3 ? '🥉 3위' : `#${u.rank}위`
                      return (
                        <div
                          key={u.user}
                          className="flex flex-col justify-between rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]"
                          style={{ borderTop: `4px solid ${u.color}` }}
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span className="text-base font-extrabold">{u.user}</span>
                              <span
                                className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                                style={{
                                  backgroundColor: `${u.color}22`,
                                  color: u.color,
                                  border: `1px solid ${u.color}55`,
                                }}
                              >
                                {medal}
                              </span>
                            </div>
                            <div className="mt-2 text-2xl font-extrabold tabular-nums" style={{ color: u.color }}>
                              {u.msgCount.toLocaleString()}개{' '}
                              <span className="text-xs font-semibold opacity-80">({u.sharePct}%)</span>
                            </div>
                            <div className="mt-2 mb-3 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.min(100, u.sharePct)}%`, backgroundColor: u.color }}
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-slate-100 p-2 dark:bg-white/[0.04]">
                              <div className="opacity-70">총 글자수</div>
                              <div className="font-bold tabular-nums">{u.totalChars.toLocaleString()}자</div>
                            </div>
                            <div className="rounded-xl bg-slate-100 p-2 dark:bg-white/[0.04]">
                              <div className="opacity-70">평균 길이</div>
                              <div className="font-bold tabular-nums">{u.avgLen}자</div>
                            </div>
                            <div className="rounded-xl bg-slate-100 p-2 dark:bg-white/[0.04]">
                              <div className="opacity-70">일평균 대화</div>
                              <div className="font-bold tabular-nums">{u.dailyAvg}개/일</div>
                            </div>
                            <div className="rounded-xl bg-slate-100 p-2 dark:bg-white/[0.04]">
                              <div className="opacity-70">최장 메시지</div>
                              <div className="font-bold tabular-nums">{u.maxLen.toLocaleString()}자</div>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>

                {/* 참여자별 비교 차트 3종 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">📊 참여자별 메시지 개수</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={baseData.userStats}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}개`, '메시지 개수']}
                          />
                          <Bar dataKey="msgCount" radius={[8, 8, 0, 0]}>
                            {baseData.userStats.map((u) => (
                              <Cell key={u.user} fill={u.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">📝 참여자별 총 글자수</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...baseData.userStats].sort((a, b) => b.totalChars - a.totalChars)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}자`, '총 글자수']}
                          />
                          <Bar dataKey="totalChars" radius={[8, 8, 0, 0]}>
                            {[...baseData.userStats]
                              .sort((a, b) => b.totalChars - a.totalChars)
                              .map((u) => (
                                <Cell key={u.user} fill={u.color} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">📏 참여자별 평균 메시지 길이</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...baseData.userStats].sort((a, b) => b.avgLen - a.avgLen)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val) => [`${Number(val ?? 0)}자`, '평균 메시지 길이']}
                          />
                          <ReferenceLine
                            y={baseData.overallAvgLen}
                            stroke="#94a3b8"
                            strokeDasharray="4 4"
                          />
                          <Bar dataKey="avgLen" radius={[8, 8, 0, 0]}>
                            {[...baseData.userStats]
                              .sort((a, b) => b.avgLen - a.avgLen)
                              .map((u) => (
                                <Cell key={u.user} fill={u.color} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 가장 긴 메시지 기록 */}
                {baseData.longestInfo && (
                  <section className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-bold">🏆 가장 긴 메시지 기록</h4>
                      <div className="flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-blue-500/15 px-3 py-1 font-semibold text-blue-600 dark:text-blue-300">
                          👤 {baseData.longestInfo.user}
                        </span>
                        <span className="rounded-full bg-amber-500/15 px-3 py-1 font-semibold text-amber-600 dark:text-amber-300">
                          📏 {baseData.longestInfo.length.toLocaleString()}자
                        </span>
                        <span className="rounded-full bg-slate-500/15 px-3 py-1 font-medium">
                          🕒 {baseData.longestInfo.date}
                        </span>
                      </div>
                    </div>
                    <pre className="max-h-60 overflow-y-auto rounded-xl border border-black/10 bg-slate-100/80 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words dark:border-white/10 dark:bg-[#060914]/80">
                      {baseData.longestInfo.message}
                    </pre>
                  </section>
                )}

                {/* 데이터 미리보기 (처음 10개 행) */}
                <section className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                  <h4 className="mb-3 text-sm font-bold">📋 원본 데이터 미리보기 (처음 10개 행)</h4>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-black/10 text-slate-500 dark:border-white/10 dark:text-slate-400">
                          <th className="py-2 pr-3 font-semibold">#</th>
                          <th className="py-2 pr-4 font-semibold">Date</th>
                          <th className="py-2 pr-4 font-semibold">User</th>
                          <th className="py-2 font-semibold">Message</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5 dark:divide-white/5">
                        {baseData.previewRows.map((r, i) => (
                          <tr key={i}>
                            <td className="py-2 pr-3 opacity-60">{i + 1}</td>
                            <td className="py-2 pr-4 whitespace-nowrap font-mono">{r.Date}</td>
                            <td className="py-2 pr-4 whitespace-nowrap font-semibold">{r.User || '-'}</td>
                            <td className="max-w-xl truncate py-2">{r.Message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )}

            {/* =========================================================
                탭 2. ⏰ 시간 분석
               ========================================================= */}
            {activeTab === 'time' && baseData.timeSummary && (
              <div className="flex flex-col gap-5">
                <div className="relative isolate grid grid-cols-1 gap-3.5 overflow-hidden rounded-3xl p-4 md:grid-cols-3">
                  <AmbientBackdrop variant="violet" />

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">🔥 대화가 가장 활발한 시간대</span>
                    <div className="mt-2 text-2xl font-extrabold">
                      {baseData.timeSummary.peakHourLabel}{' '}
                      <span className="text-sm font-medium opacity-75">
                        ({baseData.timeSummary.peakHourRange})
                      </span>
                    </div>
                    <span className="mt-2 text-xs opacity-75">
                      {baseData.timeSummary.peakHourCount.toLocaleString()}개 (
                      {baseData.timeSummary.peakHourPct}%)
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">📅 대화가 가장 활발한 요일</span>
                    <div className="mt-2 text-2xl font-extrabold">{baseData.timeSummary.peakWeekday}</div>
                    <span className="mt-2 text-xs opacity-75">
                      {baseData.timeSummary.peakWeekdayCount.toLocaleString()}개 (
                      {baseData.timeSummary.peakWeekdayPct}%)
                    </span>
                  </GlassCard>

                  <GlassCard tint={0.58} className="flex flex-col justify-between rounded-2xl p-5">
                    <span className="text-xs font-semibold opacity-75">📈 대화가 가장 활발했던 달</span>
                    <div className="mt-2 text-2xl font-extrabold">{baseData.timeSummary.peakMonthKo}</div>
                    <span className="mt-2 text-xs opacity-75">
                      {baseData.timeSummary.peakMonthCount.toLocaleString()}개
                    </span>
                  </GlassCard>
                </div>

                {/* 시간대별 0~23시 막대그래프 */}
                <section className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                  <h4 className="mb-3 text-sm font-bold">🕒 시간대별 메시지 분포 (0시 ~ 23시)</h4>
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={baseData.hourly}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis dataKey="label" stroke={axisColor} fontSize={11} interval={0} />
                        <YAxis stroke={axisColor} fontSize={11} />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(val, _name, item) => [
                            `${Number(val ?? 0).toLocaleString()}개 (${item.payload.sharePct}%)`,
                            item.payload.range,
                          ]}
                        />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                          {baseData.hourly.map((h) => (
                            <Cell key={h.hour} fill={h.isPeak ? '#F59E0B' : '#3B82F6'} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* 요일별(월~일) & 월별 추이 선 그래프 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_1.4fr]">
                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">📆 요일별 메시지 분포 (월 ~ 일)</h4>
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={baseData.weekdays}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="weekday" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}개 (${item.payload.sharePct}%)`,
                              '메시지 수',
                            ]}
                          />
                          <Bar dataKey="count" radius={[8, 8, 0, 0]}>
                            {baseData.weekdays.map((w) => (
                              <Cell key={w.weekday} fill={w.isPeak ? '#F59E0B' : '#10B981'} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">📈 월별 메시지 추이</h4>
                    <div className="h-72">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={baseData.monthly}>
                          <defs>
                            <linearGradient id="monthFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.4} />
                              <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="month" stroke={axisColor} fontSize={11} minTickGap={24} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            labelFormatter={(_l, payload) => payload?.[0]?.payload?.monthKo ?? ''}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}개`, '월간 메시지']}
                          />
                          <Area
                            type="monotone"
                            dataKey="count"
                            stroke="#8B5CF6"
                            strokeWidth={2.5}
                            fill="url(#monthFill)"
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 시간대별 차트 자동 해석 */}
                <section className="rounded-2xl border border-black/10 bg-white/80 p-4 text-xs leading-relaxed dark:border-white/10 dark:bg-white/[0.04]">
                  <h4 className="mb-2 text-sm font-bold">💡 시간대별 차트 해석 요약</h4>
                  <ul className="list-disc space-y-1.5 pl-4 text-slate-700 dark:text-slate-300">
                    <li>
                      <b>시간대 패턴</b>: 일과 시간대(09~17시)에 전체 대화의{' '}
                      <b>{baseData.timeSummary.worktimePct}%</b>가 집중되어 있습니다. 오후(12~17시){' '}
                      <b>{baseData.timeSummary.afternoonPct}%</b> · 오전(06~11시){' '}
                      <b>{baseData.timeSummary.morningPct}%</b> · 저녁/밤(18~23시){' '}
                      <b>{baseData.timeSummary.eveningPct}%</b> · 새벽(00~05시){' '}
                      <b>{baseData.timeSummary.dawnPct}%</b> 순이며,{' '}
                      <b>{baseData.timeSummary.peakHourLabel}</b>에 가장 활발합니다.
                    </li>
                    <li>
                      <b>요일 패턴</b>: 평일(월~금) 비중이 <b>{baseData.timeSummary.weekdayPct}%</b>, 주말 비중이{' '}
                      <b>{baseData.timeSummary.weekendPct}%</b>로 평일 일평균 대화량이 주말의 약{' '}
                      <b>{baseData.timeSummary.weekdayVsWeekendRatio}배</b>입니다. 가장 활발한 요일은{' '}
                      <b>{baseData.timeSummary.peakWeekday}</b>입니다.
                    </li>
                    <li>
                      <b>월별 추이</b>: 총 <b>{baseData.timeSummary.totalMonths}개월</b> 동안 월평균 약{' '}
                      <b>{baseData.timeSummary.monthlyAvg.toLocaleString()}개</b>의 대화가 오갔으며,{' '}
                      <b>{baseData.timeSummary.peakMonthKo}</b>에{' '}
                      <b>{baseData.timeSummary.peakMonthCount.toLocaleString()}개</b>로 최고치를 기록했습니다.
                    </li>
                  </ul>
                </section>
              </div>
            )}

            {/* =========================================================
                탭 3. 🔤 단어 분석
               ========================================================= */}
            {activeTab === 'word' && wordData && (
              <div className="flex flex-col gap-5">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white/80 px-4 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                  <div className="text-xs text-slate-600 dark:text-slate-300">
                    🧹 제외 완료: 1글자 단어 · 시스템 메시지(사진, 이모티콘, 동영상, 보이스톡 등) · URL 링크 · 숫자만 있는 메시지
                  </div>
                  <Switch
                    label="ㅋㅋ·ㅎㅎ·ㅠㅠ 단순 자모 제외"
                    checked={excludeLaughJamo}
                    onChange={setExcludeLaughJamo}
                    size="sm"
                  />
                </div>

                {/* 전체 TOP 20 & 한글 워드클라우드 */}
                <section className="grid grid-cols-1 gap-3 xl:grid-cols-[1.05fr_1fr]">
                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">🏆 전체 메시지 자주 쓰는 단어 TOP 20</h4>
                    <div className="h-[470px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={wordData.topOverall} layout="vertical" margin={{ left: 16, right: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                          <XAxis type="number" stroke={axisColor} fontSize={11} />
                          <YAxis type="category" dataKey="word" stroke={axisColor} fontSize={12} width={68} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val) => [`${Number(val ?? 0).toLocaleString()}회`, '사용 횟수']}
                          />
                          <Bar dataKey="count" fill="#3B82F6" radius={[0, 6, 6, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="flex flex-col justify-between rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <div className="mb-2 flex items-center justify-between">
                      <h4 className="text-sm font-bold">☁️ 전체 대화 한글 워드클라우드</h4>
                      <span className="text-[11px] opacity-65">
                        추출 단어 {wordData.totalTokens.toLocaleString()}개
                      </span>
                    </div>
                    <KoreanWordCloud items={wordData.wordCloudItems} />
                  </div>
                </section>

                {/* 참여자별 TOP 10 */}
                <section className="flex flex-col gap-3">
                  <h4 className="text-sm font-bold">👤 참여자별 자주 쓰는 단어 TOP 10</h4>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {baseData.participants
                      .filter((u) => (wordData.userTop10[u]?.length ?? 0) > 0)
                      .map((u) => (
                        <div
                          key={u}
                          className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]"
                        >
                          <h5 className="mb-2 text-xs font-bold" style={{ color: baseData.colorMap[u] }}>
                            💬 {u}님의 자주 쓰는 단어 TOP 10
                          </h5>
                          <div className="h-64">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart
                                data={wordData.userTop10[u]}
                                layout="vertical"
                                margin={{ left: 10, right: 16 }}
                              >
                                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                                <XAxis type="number" stroke={axisColor} fontSize={11} />
                                <YAxis type="category" dataKey="word" stroke={axisColor} fontSize={12} width={64} />
                                <Tooltip
                                  contentStyle={tooltipStyle}
                                  formatter={(val) => [`${Number(val ?? 0).toLocaleString()}회`, u]}
                                />
                                <Bar dataKey="count" fill={baseData.colorMap[u]} radius={[0, 6, 6, 0]} />
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      ))}
                  </div>
                </section>

                {/* 'ㅋ' vs 'ㅎ' 포함 메시지 횟수 비교 */}
                <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">🤣 &lsquo;ㅋ&rsquo; 포함된 메시지 횟수 비교</h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...wordData.laughStats].sort((a, b) => b.kCount - a.kCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (본인 대사 중 ${item.payload.kPct}%)`,
                              "'ㅋ' 포함",
                            ]}
                          />
                          <Bar dataKey="kCount" radius={[8, 8, 0, 0]}>
                            {[...wordData.laughStats]
                              .sort((a, b) => b.kCount - a.kCount)
                              .map((s) => (
                                <Cell key={s.user} fill={s.color} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">😊 &lsquo;ㅎ&rsquo; 포함된 메시지 횟수 비교</h4>
                    <div className="h-60">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...wordData.laughStats].sort((a, b) => b.hCount - a.hCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (본인 대사 중 ${item.payload.hPct}%)`,
                              "'ㅎ' 포함",
                            ]}
                          />
                          <Bar dataKey="hCount" radius={[8, 8, 0, 0]}>
                            {[...wordData.laughStats]
                              .sort((a, b) => b.hCount - a.hCount)
                              .map((s) => (
                                <Cell key={s.user} fill={s.color} />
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
                탭 4. ⚡ 답장 속도
               ========================================================= */}
            {activeTab === 'reply' && replyData && (
              <div className="flex flex-col gap-5">
                {/* 컨트롤 바: 진짜 WebGL2 액체 목(neck) 팝업 GlassSelect + Switch */}
                <div className="relative isolate flex flex-wrap items-end justify-between gap-4 rounded-3xl p-4">
                  <AmbientBackdrop variant="emerald" />
                  <GlassSelect
                    label="🙋 기준 참여자('나') 선택"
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
                      />
                    )}
                    <span className="text-xs opacity-75">
                      유효 답장 {replyData.validReplies.toLocaleString()}건 (연속 메시지{' '}
                      {replyData.consecutiveExcluded.toLocaleString()}건 · 6시간 이상 공백{' '}
                      {replyData.newConvExcluded.toLocaleString()}건 제외)
                    </span>
                  </div>
                </div>

                {/* 선택한 '나'의 답장 속도 요약 GlassCard 4종 */}
                {(() => {
                  const meStat =
                    replyData.userStats.find((u) => u.user === selectedMe) ?? replyData.userStats[0]
                  if (!meStat) return null
                  return (
                    <div className="relative isolate flex flex-col gap-3 overflow-hidden rounded-3xl p-4">
                      <AmbientBackdrop variant="emerald" />
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <GlassCard tint={0.58} className="rounded-2xl p-4">
                          <span className="text-xs font-semibold opacity-75">
                            ⏱️ {meStat.user}님 평균 답장 시간
                          </span>
                          <div className="mt-2 text-2xl font-extrabold">{meStat.avgLabel}</div>
                          <span className="mt-1 block text-xs opacity-70">상대방 메시지 이후 평균</span>
                        </GlassCard>

                        <GlassCard tint={0.58} className="rounded-2xl p-4">
                          <span className="text-xs font-semibold opacity-75">⚡ 평소 체감(중앙값) 속도</span>
                          <div className="mt-2 text-2xl font-extrabold">{meStat.medianLabel}</div>
                          <span className="mt-1 block text-xs opacity-70">실시간 대화 시 반응 속도</span>
                        </GlassCard>

                        <GlassCard tint={0.58} className="rounded-2xl p-4">
                          <span className="text-xs font-semibold opacity-75">💬 총 유효 답장 횟수</span>
                          <div className="mt-2 text-2xl font-extrabold tabular-nums">
                            {meStat.replyCount.toLocaleString()}회
                          </div>
                          <span className="mt-1 block text-xs opacity-70">6시간 이내 답장 기준</span>
                        </GlassCard>

                        <GlassCard tint={0.58} className="rounded-2xl p-4">
                          <span className="text-xs font-semibold opacity-75">
                            🙈 1시간 이상 미답장 (읽씹)
                          </span>
                          <div className="mt-2 text-2xl font-extrabold tabular-nums">
                            {meStat.over1hCount.toLocaleString()}회{' '}
                            <span className="text-sm font-semibold opacity-75">({meStat.over1hPct}%)</span>
                          </div>
                          <span className="mt-1 block text-xs opacity-70">1시간~6시간 지연 답장</span>
                        </GlassCard>
                      </div>

                      {meStat.byPartner.length > 0 && (
                        <div className="px-1 text-xs opacity-85">
                          <b>상대방별 {meStat.user}님의 평균 답장 속도:</b>{' '}
                          {meStat.byPartner
                            .map((p) => `${p.partner} 메시지 후 ${p.avgLabel} (${p.count.toLocaleString()}회)`)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* 참여자별 평균 답장 시간 비교 & 읽씹 카운트 차트 */}
                <section className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">⏱️ 참여자별 평균 답장 시간 비교 (분, 낮을수록 빠름)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={replyData.userStats}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(_val, _n, item) => [
                              `${item.payload.avgLabel} (중앙값 ${item.payload.medianLabel})`,
                              '평균 답장 속도',
                            ]}
                          />
                          <Bar dataKey="avgMin" radius={[8, 8, 0, 0]}>
                            {replyData.userStats.map((u) => (
                              <Cell key={u.user} fill={u.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                    <h4 className="mb-3 text-sm font-bold">🙈 1시간 이상 읽고 답장하지 않은 횟수 (읽씹 카운트)</h4>
                    <div className="h-64">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={[...replyData.userStats].sort((a, b) => b.over1hCount - a.over1hCount)}>
                          <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                          <XAxis dataKey="user" stroke={axisColor} fontSize={12} />
                          <YAxis stroke={axisColor} fontSize={11} />
                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(val, _n, item) => [
                              `${Number(val ?? 0).toLocaleString()}회 (${item.payload.over1hPct}%)`,
                              '1시간 이상 지연',
                            ]}
                          />
                          <Bar dataKey="over1hCount" radius={[8, 8, 0, 0]}>
                            {[...replyData.userStats]
                              .sort((a, b) => b.over1hCount - a.over1hCount)
                              .map((u) => (
                                <Cell key={u.user} fill={u.color} />
                              ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </section>

                {/* 가장 빠른 답장 TOP 5 */}
                <section className="rounded-2xl border border-black/10 bg-white/80 p-4 dark:border-white/10 dark:bg-white/[0.04]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-bold">🚀 가장 빠른 답장 TOP 5</h4>
                    <Switch
                      label="0초(같은 초 동시 전송) 제외하고 1초 이상만 보기"
                      checked={excludeZeroSec}
                      onChange={setExcludeZeroSec}
                      size="sm"
                    />
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-black/10 text-slate-500 dark:border-white/10 dark:text-slate-400">
                          <th className="py-2 pr-3 font-semibold">순위</th>
                          <th className="py-2 pr-4 font-semibold">소요 시간</th>
                          <th className="py-2 pr-4 font-semibold">답장한 사람</th>
                          <th className="py-2 pr-4 font-semibold">답장 내용</th>
                          <th className="py-2 pr-4 font-semibold">이전 발신자</th>
                          <th className="py-2 pr-4 font-semibold">이전 메시지</th>
                          <th className="py-2 font-semibold">시각</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-black/5 dark:divide-white/5">
                        {(() => {
                          const pool = excludeZeroSec
                            ? replyData.events.filter((e) => e.diffSec > 0)
                            : replyData.events
                          const top5 = [...(pool.length > 0 ? pool : replyData.events)]
                            .sort((a, b) => a.diffSec - b.diffSec || a.ts - b.ts)
                            .slice(0, 5)
                          return top5.map((ev, idx) => (
                            <tr key={`${ev.ts}-${idx}`}>
                              <td className="py-2 pr-3 font-bold">{idx + 1}위</td>
                              <td className="py-2 pr-4 whitespace-nowrap font-bold text-emerald-500">
                                {ev.diffSec === 0 ? '0초 (1초 미만)' : formatDurationKo(ev.diffSec)}
                              </td>
                              <td className="py-2 pr-4 whitespace-nowrap font-semibold">{ev.user}</td>
                              <td className="max-w-xs truncate py-2 pr-4">{ev.message}</td>
                              <td className="py-2 pr-4 whitespace-nowrap opacity-80">{ev.prevUser}</td>
                              <td className="max-w-xs truncate py-2 pr-4 opacity-75">{ev.prevMsg}</td>
                              <td className="py-2 whitespace-nowrap font-mono opacity-70">{ev.dateStr}</td>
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
