import Papa from 'papaparse'

export interface RawChatRow {
  Date: string
  User: string
  Message: string
}

export interface ParsedMessage {
  dateStr: string
  dt: Date | null
  ts: number | null
  user: string
  message: string
}

export interface UserStat {
  user: string
  color: string
  rank: number
  msgCount: number
  sharePct: number
  totalChars: number
  avgLen: number
  maxLen: number
  dailyAvg: number
}

export interface LongestMessageInfo {
  user: string
  date: string
  length: number
  message: string
}

export interface HourlyBucket {
  hour: number
  label: string
  range: string
  count: number
  sharePct: number
  isPeak: boolean
}

export interface WeekdayBucket {
  idx: number
  weekday: string
  count: number
  sharePct: number
  isPeak: boolean
}

export interface MonthlyBucket {
  month: string
  monthKo: string
  count: number
  sharePct: number
  isPeak: boolean
}

export interface TimeSummary {
  analyzedCount: number
  startDate: string
  endDate: string
  durationDays: number
  activeDays: number
  peakHourLabel: string
  peakHourRange: string
  peakHourCount: number
  peakHourPct: number
  quietHourLabel: string
  quietHourCount: number
  dawnPct: number
  morningPct: number
  afternoonPct: number
  eveningPct: number
  worktimePct: number
  peakWeekday: string
  peakWeekdayCount: number
  peakWeekdayPct: number
  quietWeekday: string
  quietWeekdayCount: number
  weekdayPct: number
  weekendPct: number
  weekdayVsWeekendRatio: number
  totalMonths: number
  monthlyAvg: number
  peakMonth: string
  peakMonthKo: string
  peakMonthCount: number
}

export interface WordItem {
  word: string
  count: number
}

export interface LaughStat {
  user: string
  color: string
  totalMsgs: number
  kCount: number
  hCount: number
  kPct: number
  hPct: number
}

export interface PartnerReplyStat {
  partner: string
  count: number
  avgSec: number
  avgLabel: string
}

export interface UserReplyStat {
  user: string
  color: string
  replyCount: number
  avgSec: number
  avgMin: number
  medianSec: number
  avgLabel: string
  medianLabel: string
  over1hCount: number
  over1hPct: number
  byPartner: PartnerReplyStat[]
}

export interface ReplyEvent {
  ts: number
  dateStr: string
  prevUser: string
  prevMsg: string
  user: string
  message: string
  diffSec: number
}

export interface BaseAnalysisResult {
  fileName: string
  totalRows: number
  validUserMessages: number
  systemMessageCount: number
  totalCharsAll: number
  overallAvgLen: number
  durationDays: number
  activeDays: number
  periodStr: string
  dailyAvgMsgs: number
  activeDailyAvg: number
  participants: string[]
  detectedBots: string[]
  colorMap: Record<string, string>
  userStats: UserStat[]
  longestInfo: LongestMessageInfo | null
  previewRows: RawChatRow[]
  hourly: HourlyBucket[]
  weekdays: WeekdayBucket[]
  monthly: MonthlyBucket[]
  timeSummary: TimeSummary | null
  messages: ParsedMessage[]
}

export const CHART_PALETTE = [
  '#2C3E50', // Deep Slate Navy
  '#52657A', // Muted Steel
  '#738598', // Cool Pewter
  '#94A3B8', // Soft Slate
  '#475569', // Charcoal Slate
  '#64748B', // Neutral Steel
  '#8292A2', // Architectural Grey
  '#374151', // Graphite
]

const WEEKDAY_KO = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']

const SYSTEM_MSG_RE =
  /^(?:사진(?:\s*\d+장)?|동영상(?:\s*\d+개)?|이모티콘|음성메시지|(?:보이스톡|페이스톡)(?:\s+.*|:.*)?|메시지가 삭제되었습니다\.?|삭제된 메시지입니다\.?|Chat Loss|(?:파일|연락처|선물|송금|지도)(?:\s*:.*)?|톡게시판\s*'.*':.*|샵검색:\s*.*)$/i

const URL_RE =
  /(?:https?:\/\/\S+|www\.\S+|[a-zA-Z0-9.-]+\.(?:com|co\.kr|kr|net|org|io|me|gg|tv)(?:\/\S*)?)/gi

const NUMBER_ONLY_MSG_RE = /^[\d\s:.,/\-+%]+$/
const WORD_TOKEN_RE = /[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+/g
const LAUGH_CRY_JAMO_RE = /^[ㅋㅎㅠㅜㅡ]+$/

const ONE_HOUR_SEC = 3600
const SIX_HOURS_SEC = 6 * 3600

export function formatDurationKo(seconds: number): string {
  if (!Number.isFinite(seconds)) return '-'
  const sec = Math.max(0, seconds)
  if (sec < 60) {
    return Number.isInteger(sec) ? `${sec}초` : `${sec.toFixed(1)}초`
  }
  const totalSec = Math.round(sec)
  if (totalSec < 3600) {
    const mins = Math.floor(totalSec / 60)
    const remSec = totalSec % 60
    return `${mins}분 ${remSec}초`
  }
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  return `${hours}시간 ${mins}분`
}

export function decodeCsvBytes(buffer: ArrayBuffer): string {
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    return utf8.replace(/^\uFEFF/, '')
  } catch {
    try {
      return new TextDecoder('euc-kr').decode(buffer)
    } catch {
      return new TextDecoder('utf-8').decode(buffer).replace(/^\uFEFF/, '')
    }
  }
}

function parseKakaoDate(raw: string): Date | null {
  const s = raw.trim()
  if (!s) return null

  // ISO-like: 2023-07-17 14:37:15
  const isoMatch = s.match(
    /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/,
  )
  if (isoMatch) {
    const [, y, m, d, hh, mm, ss] = isoMatch
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      ss ? Number(ss) : 0,
    )
    return Number.isNaN(dt.getTime()) ? null : dt
  }

  // Korean AM/PM: 2023. 7. 17. 오후 2:37
  const koMatch = s.match(
    /^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})\.?\s*(오전|오후)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?$/,
  )
  if (koMatch) {
    const [, y, m, d, ampm, hhRaw, mm, ss] = koMatch
    let hh = Number(hhRaw)
    if (ampm === '오후' && hh !== 12) hh += 12
    else if (ampm === '오전' && hh === 12) hh = 0
    const dt = new Date(
      Number(y),
      Number(m) - 1,
      Number(d),
      hh,
      Number(mm),
      ss ? Number(ss) : 0,
    )
    return Number.isNaN(dt.getTime()) ? null : dt
  }

  const fallback = new Date(s)
  return Number.isNaN(fallback.getTime()) ? null : fallback
}

function formatYmd(dt: Date): string {
  const y = dt.getFullYear()
  const m = String(dt.getMonth() + 1).padStart(2, '0')
  const d = String(dt.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseAndAnalyzeBase(
  csvText: string,
  fileName: string,
): BaseAnalysisResult {
  const parsed = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  })

  const rawFields = (parsed.meta.fields ?? []).map((f) => f.trim())
  const required = ['Date', 'User', 'Message']
  const missing = required.filter((col) => !rawFields.includes(col))
  if (missing.length > 0) {
    throw new Error(
      `필수 칼럼이 누락되었습니다: ${missing.join(', ')} (현재 칼럼: ${rawFields.join(', ') || '없음'})`,
    )
  }

  // Map normalized keys
  const keyMap: Record<string, string> = {}
  for (const original of parsed.meta.fields ?? []) {
    keyMap[original.trim()] = original
  }

  const messages: ParsedMessage[] = []
  const previewRows: RawChatRow[] = []

  for (let i = 0; i < parsed.data.length; i++) {
    const row = parsed.data[i]
    const dateStr = (row[keyMap.Date] ?? '').toString()
    const userRaw = (row[keyMap.User] ?? '').toString()
    const msgStr = (row[keyMap.Message] ?? '').toString()

    if (i < 10) {
      previewRows.push({
        Date: dateStr,
        User: userRaw,
        Message: msgStr,
      })
    }

    const dt = parseKakaoDate(dateStr)
    messages.push({
      dateStr,
      dt,
      ts: dt ? dt.getTime() : null,
      user: userRaw.trim(),
      message: msgStr,
    })
  }

  const totalRows = messages.length

  // 1. User statistics
  const userAgg = new Map<
    string,
    { count: number; chars: number; maxLen: number }
  >()
  let validUserMessages = 0
  let totalCharsAll = 0
  let longestInfo: LongestMessageInfo | null = null

  for (const m of messages) {
    if (!m.user) continue
    validUserMessages++
    const len = Array.from(m.message).length
    totalCharsAll += len

    const cur = userAgg.get(m.user)
    if (!cur) {
      userAgg.set(m.user, { count: 1, chars: len, maxLen: len })
    } else {
      cur.count += 1
      cur.chars += len
      if (len > cur.maxLen) cur.maxLen = len
    }

    if (!longestInfo || len > longestInfo.length) {
      longestInfo = {
        user: m.user,
        date: m.dateStr,
        length: len,
        message: m.message,
      }
    }
  }

  const systemMessageCount = totalRows - validUserMessages
  const overallAvgLen =
    validUserMessages > 0
      ? Number((totalCharsAll / validUserMessages).toFixed(1))
      : 0

  // 2. Time statistics
  const validTimeMsgs = messages.filter((m) => m.dt !== null && m.user !== '')
  const timeTarget =
    validTimeMsgs.length > 0
      ? validTimeMsgs
      : messages.filter((m) => m.dt !== null)

  let hourly: HourlyBucket[] = []
  let weekdays: WeekdayBucket[] = []
  let monthly: MonthlyBucket[] = []
  let timeSummary: TimeSummary | null = null
  let durationDays = 1
  let activeDays = 1
  let periodStr = '날짜 정보 없음'

  if (timeTarget.length > 0) {
    const hourCounts = new Array<number>(24).fill(0)
    const weekdayCounts = new Array<number>(7).fill(0)
    const monthMap = new Map<string, number>()
    const activeDaySet = new Set<string>()

    let minDt = timeTarget[0].dt!
    let maxDt = timeTarget[0].dt!

    for (const m of timeTarget) {
      const dt = m.dt!
      if (dt < minDt) minDt = dt
      if (dt > maxDt) maxDt = dt

      hourCounts[dt.getHours()]++
      // JS getDay(): 0=Sun..6=Sat -> convert to 0=Mon..6=Sun
      const monIdx = (dt.getDay() + 6) % 7
      weekdayCounts[monIdx]++

      const ymd = formatYmd(dt)
      activeDaySet.add(ymd)
      const ym = ymd.slice(0, 7)
      monthMap.set(ym, (monthMap.get(ym) ?? 0) + 1)
    }

    const startDay = new Date(
      minDt.getFullYear(),
      minDt.getMonth(),
      minDt.getDate(),
    )
    const endDay = new Date(
      maxDt.getFullYear(),
      maxDt.getMonth(),
      maxDt.getDate(),
    )
    durationDays = Math.max(
      1,
      Math.round((endDay.getTime() - startDay.getTime()) / 86400000) + 1,
    )
    activeDays = Math.max(1, activeDaySet.size)
    const startDate = formatYmd(minDt)
    const endDate = formatYmd(maxDt)
    periodStr = `${startDate} ~ ${endDate}`

    const analyzedCount = timeTarget.length
    const maxHourCnt = Math.max(...hourCounts)
    hourly = hourCounts.map((cnt, h) => ({
      hour: h,
      label: `${h}시`,
      range: `${String(h).padStart(2, '0')}:00 ~ ${String(h).padStart(2, '0')}:59`,
      count: cnt,
      sharePct: Number(((cnt / analyzedCount) * 100).toFixed(1)),
      isPeak: cnt === maxHourCnt && maxHourCnt > 0,
    }))

    const maxWeekCnt = Math.max(...weekdayCounts)
    weekdays = weekdayCounts.map((cnt, idx) => ({
      idx,
      weekday: WEEKDAY_KO[idx],
      count: cnt,
      sharePct: Number(((cnt / analyzedCount) * 100).toFixed(1)),
      isPeak: cnt === maxWeekCnt && maxWeekCnt > 0,
    }))

    // Continuous months from minDt to maxDt
    const rawMonths: { month: string; monthKo: string; count: number }[] = []
    let curY = minDt.getFullYear()
    let curM = minDt.getMonth() + 1
    const endY = maxDt.getFullYear()
    const endM = maxDt.getMonth() + 1
    while (curY < endY || (curY === endY && curM <= endM)) {
      const mmStr = String(curM).padStart(2, '0')
      const key = `${curY}-${mmStr}`
      rawMonths.push({
        month: key,
        monthKo: `${curY}년 ${mmStr}월`,
        count: monthMap.get(key) ?? 0,
      })
      curM++
      if (curM > 12) {
        curM = 1
        curY++
      }
    }
    const maxMonthCnt = Math.max(...rawMonths.map((r) => r.count))
    monthly = rawMonths.map((r) => ({
      ...r,
      sharePct: Number(((r.count / analyzedCount) * 100).toFixed(1)),
      isPeak: r.count === maxMonthCnt && maxMonthCnt > 0,
    }))

    const peakHour = hourly.reduce((a, b) => (b.count > a.count ? b : a))
    const quietHour = hourly.reduce((a, b) => (b.count < a.count ? b : a))
    const peakWeek = weekdays.reduce((a, b) => (b.count > a.count ? b : a))
    const quietWeek = weekdays.reduce((a, b) => (b.count < a.count ? b : a))
    const peakMonth = monthly.reduce((a, b) => (b.count > a.count ? b : a))

    const sumSlice = (arr: number[], from: number, to: number) =>
      arr.slice(from, to + 1).reduce((s, v) => s + v, 0)

    const dawnCnt = sumSlice(hourCounts, 0, 5)
    const morningCnt = sumSlice(hourCounts, 6, 11)
    const afternoonCnt = sumSlice(hourCounts, 12, 17)
    const eveningCnt = sumSlice(hourCounts, 18, 23)
    const worktimeCnt = sumSlice(hourCounts, 9, 17)

    const weekdaySum = sumSlice(weekdayCounts, 0, 4)
    const weekendSum = sumSlice(weekdayCounts, 5, 6)

    timeSummary = {
      analyzedCount,
      startDate,
      endDate,
      durationDays,
      activeDays,
      peakHourLabel: peakHour.label,
      peakHourRange: peakHour.range,
      peakHourCount: peakHour.count,
      peakHourPct: peakHour.sharePct,
      quietHourLabel: quietHour.label,
      quietHourCount: quietHour.count,
      dawnPct: Number(((dawnCnt / analyzedCount) * 100).toFixed(1)),
      morningPct: Number(((morningCnt / analyzedCount) * 100).toFixed(1)),
      afternoonPct: Number(((afternoonCnt / analyzedCount) * 100).toFixed(1)),
      eveningPct: Number(((eveningCnt / analyzedCount) * 100).toFixed(1)),
      worktimePct: Number(((worktimeCnt / analyzedCount) * 100).toFixed(1)),
      peakWeekday: peakWeek.weekday,
      peakWeekdayCount: peakWeek.count,
      peakWeekdayPct: peakWeek.sharePct,
      quietWeekday: quietWeek.weekday,
      quietWeekdayCount: quietWeek.count,
      weekdayPct: Number(((weekdaySum / analyzedCount) * 100).toFixed(1)),
      weekendPct: Number(((weekendSum / analyzedCount) * 100).toFixed(1)),
      weekdayVsWeekendRatio:
        weekendSum > 0
          ? Number(((weekdaySum / 5) / (weekendSum / 2)).toFixed(1))
          : 0,
      totalMonths: monthly.length,
      monthlyAvg: Math.round(analyzedCount / monthly.length),
      peakMonth: peakMonth.month,
      peakMonthKo: peakMonth.monthKo,
      peakMonthCount: peakMonth.count,
    }
  }

  // Sort users by msgCount desc, then chars desc
  const sortedUsers = Array.from(userAgg.entries()).sort(
    (a, b) => b[1].count - a[1].count || b[1].chars - a[1].chars,
  )

  const colorMap: Record<string, string> = {}
  const userStats: UserStat[] = sortedUsers.map(([user, info], idx) => {
    const color = CHART_PALETTE[idx % CHART_PALETTE.length]
    colorMap[user] = color
    return {
      user,
      color,
      rank: idx + 1,
      msgCount: info.count,
      sharePct:
        validUserMessages > 0
          ? Number(((info.count / validUserMessages) * 100).toFixed(1))
          : 0,
      totalChars: info.chars,
      avgLen: Number((info.chars / info.count).toFixed(1)),
      maxLen: info.maxLen,
      dailyAvg: Number((info.count / durationDays).toFixed(1)),
    }
  })

  const participants = userStats.map((u) => u.user)
  const detectedBots = participants.filter((u) => u.endsWith('봇'))

  return {
    fileName,
    totalRows,
    validUserMessages,
    systemMessageCount,
    totalCharsAll,
    overallAvgLen,
    durationDays,
    activeDays,
    periodStr,
    dailyAvgMsgs: Number((totalRows / durationDays).toFixed(1)),
    activeDailyAvg: Number((totalRows / activeDays).toFixed(1)),
    participants,
    detectedBots,
    colorMap,
    userStats,
    longestInfo,
    previewRows,
    hourly,
    weekdays,
    monthly,
    timeSummary,
    messages,
  }
}

export function analyzeWordsAndLaughs(
  base: BaseAnalysisResult,
  excludeLaughJamo: boolean,
): {
  topOverall: WordItem[]
  wordCloudItems: WordItem[]
  userTop10: Record<string, WordItem[]>
  laughStats: LaughStat[]
  analyzedMsgs: number
  totalTokens: number
  uniqueWords: number
} {
  const overallMap = new Map<string, number>()
  const userWordMaps: Record<string, Map<string, number>> = {}
  const laughAcc: Record<string, { total: number; k: number; h: number }> = {}

  for (const p of base.participants) {
    userWordMaps[p] = new Map()
    laughAcc[p] = { total: 0, k: 0, h: 0 }
  }

  let analyzedMsgs = 0
  let totalTokens = 0

  for (const m of base.messages) {
    if (!m.user || !laughAcc[m.user]) continue
    const acc = laughAcc[m.user]
    acc.total++
    if (m.message.includes('ㅋ')) acc.k++
    if (m.message.includes('ㅎ')) acc.h++

    const trimmed = m.message.trim()
    if (!trimmed) continue
    if (SYSTEM_MSG_RE.test(trimmed)) continue

    const noUrl = trimmed.replace(URL_RE, ' ').trim()
    if (!noUrl) continue
    if (NUMBER_ONLY_MSG_RE.test(noUrl)) continue

    analyzedMsgs++
    const tokens = noUrl.match(WORD_TOKEN_RE)
    if (!tokens) continue

    const uMap = userWordMaps[m.user]
    for (const tok of tokens) {
      if (Array.from(tok).length <= 1) continue
      if (/^\d+$/.test(tok)) continue
      if (excludeLaughJamo && LAUGH_CRY_JAMO_RE.test(tok)) continue

      totalTokens++
      overallMap.set(tok, (overallMap.get(tok) ?? 0) + 1)
      uMap.set(tok, (uMap.get(tok) ?? 0) + 1)
    }
  }

  const sortedAll = Array.from(overallMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([word, count]) => ({ word, count }))

  const userTop10: Record<string, WordItem[]> = {}
  for (const p of base.participants) {
    userTop10[p] = Array.from(userWordMaps[p].entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([word, count]) => ({ word, count }))
  }

  const laughStats: LaughStat[] = base.participants.map((p) => {
    const acc = laughAcc[p]
    return {
      user: p,
      color: base.colorMap[p] ?? '#334155',
      totalMsgs: acc.total,
      kCount: acc.k,
      hCount: acc.h,
      kPct: acc.total > 0 ? Number(((acc.k / acc.total) * 100).toFixed(1)) : 0,
      hPct: acc.total > 0 ? Number(((acc.h / acc.total) * 100).toFixed(1)) : 0,
    }
  })

  return {
    topOverall: sortedAll.slice(0, 20),
    wordCloudItems: sortedAll.slice(0, 95),
    userTop10,
    laughStats,
    analyzedMsgs,
    totalTokens,
    uniqueWords: overallMap.size,
  }
}

export function analyzeReplySpeeds(
  base: BaseAnalysisResult,
  excludeBots: boolean,
): {
  userStats: UserReplyStat[]
  events: ReplyEvent[]
  consecutiveExcluded: number
  newConvExcluded: number
  validReplies: number
} {
  const botSet = new Set(excludeBots ? base.detectedBots : [])
  const valid = base.messages
    .filter((m) => m.ts !== null && m.user !== '' && !botSet.has(m.user))
    .map((m, idx) => ({ ...m, _idx: idx }))
    .sort((a, b) => a.ts! - b.ts! || a._idx - b._idx)

  if (valid.length < 2) {
    return {
      userStats: [],
      events: [],
      consecutiveExcluded: 0,
      newConvExcluded: 0,
      validReplies: 0,
    }
  }

  let consecutiveExcluded = 0
  let newConvExcluded = 0
  const events: ReplyEvent[] = []

  for (let i = 1; i < valid.length; i++) {
    const prev = valid[i - 1]
    const curr = valid[i]
    if (curr.user === prev.user) {
      consecutiveExcluded++
      continue
    }
    const diffSec = (curr.ts! - prev.ts!) / 1000
    if (diffSec < 0) continue
    if (diffSec >= SIX_HOURS_SEC) {
      newConvExcluded++
      continue
    }
    events.push({
      ts: curr.ts!,
      dateStr: curr.dateStr,
      prevUser: prev.user,
      prevMsg: prev.message.trim(),
      user: curr.user,
      message: curr.message.trim(),
      diffSec,
    })
  }

  const byUser = new Map<string, ReplyEvent[]>()
  for (const ev of events) {
    const arr = byUser.get(ev.user)
    if (arr) arr.push(ev)
    else byUser.set(ev.user, [ev])
  }

  const userStats: UserReplyStat[] = Array.from(byUser.entries())
    .map(([user, list]) => {
      const diffs = list.map((e) => e.diffSec).sort((a, b) => a - b)
      const sum = diffs.reduce((s, v) => s + v, 0)
      const avgSec = sum / diffs.length
      const mid = Math.floor(diffs.length / 2)
      const medianSec =
        diffs.length % 2 === 1
          ? diffs[mid]
          : (diffs[mid - 1] + diffs[mid]) / 2
      const over1hCount = diffs.filter((d) => d >= ONE_HOUR_SEC).length

      const partnerMap = new Map<string, { sum: number; cnt: number }>()
      for (const e of list) {
        const p = partnerMap.get(e.prevUser)
        if (p) {
          p.sum += e.diffSec
          p.cnt += 1
        } else {
          partnerMap.set(e.prevUser, { sum: e.diffSec, cnt: 1 })
        }
      }
      const byPartner: PartnerReplyStat[] = Array.from(partnerMap.entries())
        .map(([partner, info]) => {
          const pAvg = info.sum / info.cnt
          return {
            partner,
            count: info.cnt,
            avgSec: pAvg,
            avgLabel: formatDurationKo(pAvg),
          }
        })
        .sort((a, b) => a.avgSec - b.avgSec)

      return {
        user,
        color: base.colorMap[user] ?? '#334155',
        replyCount: list.length,
        avgSec,
        avgMin: Number((avgSec / 60).toFixed(2)),
        medianSec,
        avgLabel: formatDurationKo(avgSec),
        medianLabel: formatDurationKo(medianSec),
        over1hCount,
        over1hPct: Number(((over1hCount / list.length) * 100).toFixed(1)),
        byPartner,
      }
    })
    .sort((a, b) => a.avgSec - b.avgSec)

  return {
    userStats,
    events,
    consecutiveExcluded,
    newConvExcluded,
    validReplies: events.length,
  }
}
