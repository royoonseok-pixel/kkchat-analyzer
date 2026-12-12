from collections import Counter
import html
from io import BytesIO
import os
import platform
import re

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st
from wordcloud import WordCloud

st.set_page_config(
    page_title="카카오톡 대화 분석기",
    page_icon="💬",
    layout="wide",
)

# 대시보드 카드 · KPI 메트릭 · 탭 스타일 보정
st.markdown(
    "<style>"
    'div[data-baseweb="tab-list"] { gap: 10px; border-bottom: 1px solid rgba(148, 163, 184, 0.22); padding-bottom: 4px; }'
    'button[data-baseweb="tab"] { padding: 10px 20px !important; font-size: 1.02rem !important; font-weight: 600 !important; border-radius: 10px 10px 0 0 !important; }'
    'div[data-testid="stMetric"] { padding: 16px 18px; border-radius: 14px; border: 1px solid rgba(148, 163, 184, 0.26); border-top: 4px solid #3B82F6; background: linear-gradient(145deg, rgba(59, 130, 246, 0.07), rgba(148, 163, 184, 0.03)); box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04); }'
    'div[data-testid="stMetricLabel"] p { font-weight: 600 !important; font-size: 0.92rem !important; }'
    "</style>",
    unsafe_allow_html=True,
)

REQUIRED_COLUMNS = ["Date", "User", "Message"]
WEEKDAY_KO = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]
CHART_PALETTE = [
    "#3B82F6",  # Blue
    "#F59E0B",  # Amber
    "#10B981",  # Emerald
    "#8B5CF6",  # Violet
    "#F43F5E",  # Rose
    "#06B6D4",  # Cyan
    "#F97316",  # Orange
    "#6366F1",  # Indigo
]

# 카카오톡 시스템/미디어 메시지 제외 정규식
SYSTEM_MSG_RE = re.compile(
    r"^(?:"
    r"사진(?:\s*\d+장)?|"
    r"동영상(?:\s*\d+개)?|"
    r"이모티콘|"
    r"음성메시지|"
    r"(?:보이스톡|페이스톡)(?:\s+.*|:.*)?|"
    r"메시지가 삭제되었습니다\.?|삭제된 메시지입니다\.?|Chat Loss|"
    r"(?:파일|연락처|선물|송금|지도)(?:\s*:.*)?|"
    r"톡게시판\s*'.*':.*|"
    r"샵검색:\s*.*"
    r")$",
    re.IGNORECASE,
)

# URL 링크 제거 정규식
URL_RE = re.compile(
    r"(?:https?://\S+|www\.\S+|[a-zA-Z0-9.-]+\.(?:com|co\.kr|kr|net|org|io|me|gg|tv)(?:/\S*)?)",
    re.IGNORECASE,
)

# 숫자·통화시간·날짜·기호만 있는 메시지 제외 정규식 (예: 1234, 05:23, 1:02:15, 10,000)
NUMBER_ONLY_MSG_RE = re.compile(r"^[\d\s:.,/\-+%]+$")

# 단어 토큰 추출 정규식
WORD_TOKEN_RE = re.compile(r"[가-힣ㄱ-ㅎㅏ-ㅣa-zA-Z0-9]+")

# 단순 웃음/울음 자모 반복 패턴 (ㅋㅋㅋ, ㅎㅎ, ㅠㅠ, ㅜㅜ 등)
LAUGH_CRY_JAMO_RE = re.compile(r"^[ㅋㅎㅠㅜㅡ]+$")

ONE_HOUR_SEC = 3600
SIX_HOURS_SEC = 6 * 3600


def format_duration_ko(seconds: float) -> str:
    """초 단위 시간을 읽기 쉬운 한글 시간 문자열(예: '6분 39초', '14.2초')로 변환합니다."""
    if pd.isna(seconds):
        return "-"
    sec = max(0.0, float(seconds))
    if sec < 60:
        if sec.is_integer():
            return f"{int(sec)}초"
        return f"{sec:.1f}초"
    total_sec = int(round(sec))
    if total_sec < 3600:
        mins, rem_sec = divmod(total_sec, 60)
        return f"{mins}분 {rem_sec}초"
    hours, rem = divmod(total_sec, 3600)
    mins = rem // 60
    return f"{hours}시간 {mins}분"


def get_korean_font_path() -> tuple[str | None, str]:
    """운영체제에 맞는 한글 폰트 경로를 반환합니다 (Windows: malgun.ttf, Mac: AppleGothic)."""
    system = platform.system()
    if system == "Windows":
        candidates = [
            (r"C:\Windows\Fonts\malgun.ttf", "malgun.ttf (Windows 맑은 고딕)"),
            (r"C:\Windows\Fonts\malgunbd.ttf", "malgunbd.ttf (Windows 맑은 고딕 Bold)"),
        ]
    elif system == "Darwin":
        candidates = [
            ("/System/Library/Fonts/Supplemental/AppleGothic.ttf", "AppleGothic (macOS)"),
            ("/Library/Fonts/AppleGothic.ttf", "AppleGothic (macOS)"),
            ("/System/Library/Fonts/AppleGothic.ttf", "AppleGothic (macOS)"),
            ("/System/Library/Fonts/AppleSDGothicNeo.ttc", "AppleSDGothicNeo (macOS)"),
        ]
    else:
        candidates = [
            ("/usr/share/fonts/truetype/nanum/NanumGothic.ttf", "NanumGothic (Linux)"),
            ("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "NotoSansCJK (Linux)"),
        ]

    for path, label in candidates:
        if os.path.exists(path):
            return path, label
    return None, "기본 폰트 (한글 폰트를 찾지 못함)"


@st.cache_data
def load_csv(file_bytes: bytes) -> pd.DataFrame:
    """업로드된 CSV 바이트 데이터를 pandas DataFrame으로 불러옵니다."""
    for encoding in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            df = pd.read_csv(BytesIO(file_bytes), encoding=encoding)
            df.columns = df.columns.astype(str).str.strip()
            return df
        except UnicodeDecodeError:
            continue

    df = pd.read_csv(
        BytesIO(file_bytes),
        encoding="utf-8-sig",
        encoding_errors="replace",
    )
    df.columns = df.columns.astype(str).str.strip()
    return df


def parse_kakao_datetime(date_series: pd.Series) -> pd.Series:
    """카카오톡 Date 칼럼을 datetime 타입으로 파싱합니다."""
    parsed = pd.to_datetime(date_series, errors="coerce")
    if parsed.notna().any() or date_series.dropna().empty:
        return parsed

    def _normalize_ko_date(val: object) -> str:
        if pd.isna(val):
            return ""
        text = str(val).strip()
        m = re.match(
            r"(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})\.?\s*(오전|오후)\s*(\d{1,2}):(\d{2})(?::(\d{2}))?",
            text,
        )
        if not m:
            return text
        year, month, day, ampm, hour_s, minute, sec = m.groups()
        hour = int(hour_s)
        if ampm == "오후" and hour != 12:
            hour += 12
        elif ampm == "오전" and hour == 12:
            hour = 0
        sec = sec or "00"
        return f"{int(year):04d}-{int(month):02d}-{int(day):02d} {hour:02d}:{minute}:{sec}"

    normalized = date_series.map(_normalize_ko_date)
    return pd.to_datetime(normalized, errors="coerce")


@st.cache_data
def compute_user_statistics(df: pd.DataFrame) -> tuple[pd.DataFrame, dict | None, int]:
    """참여자별 통계(메시지 수, 총 글자수, 평균 길이)와 가장 긴 메시지 정보를 계산합니다."""
    work_df = df.copy()
    work_df["User_clean"] = work_df["User"].fillna("").astype(str).str.strip()
    valid_df = work_df[work_df["User_clean"] != ""].copy()
    system_message_count = len(work_df) - len(valid_df)

    if valid_df.empty:
        return pd.DataFrame(), None, system_message_count

    valid_df["Message_str"] = valid_df["Message"].fillna("").astype(str)
    valid_df["msg_len"] = valid_df["Message_str"].str.len()

    stats_df = (
        valid_df.groupby("User_clean", as_index=False)
        .agg(
            msg_count=("msg_len", "count"),
            total_chars=("msg_len", "sum"),
            avg_len=("msg_len", "mean"),
            max_len=("msg_len", "max"),
        )
        .sort_values(["msg_count", "total_chars"], ascending=[False, False])
        .reset_index(drop=True)
    )
    stats_df["share_pct"] = (stats_df["msg_count"] / len(valid_df) * 100).round(1)
    stats_df["avg_len_round"] = stats_df["avg_len"].round(1)

    longest_idx = valid_df["msg_len"].idxmax()
    longest_row = valid_df.loc[longest_idx]
    longest_info = {
        "user": str(longest_row["User_clean"]),
        "date": str(longest_row["Date"]),
        "length": int(longest_row["msg_len"]),
        "message": str(longest_row["Message_str"]),
    }

    return stats_df, longest_info, system_message_count


@st.cache_data
def compute_time_statistics(
    df: pd.DataFrame,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, dict | None]:
    """Date 칼럼을 datetime으로 파싱하여 시간대별, 요일별, 월별 통계 및 해석 지표를 계산합니다."""
    work_df = df.copy()
    work_df["dt"] = parse_kakao_datetime(work_df["Date"])
    work_df["User_clean"] = work_df["User"].fillna("").astype(str).str.strip()

    valid_dt_df = work_df[work_df["dt"].notna() & (work_df["User_clean"] != "")].copy()
    if valid_dt_df.empty:
        valid_dt_df = work_df[work_df["dt"].notna()].copy()

    if valid_dt_df.empty:
        return pd.DataFrame(), pd.DataFrame(), pd.DataFrame(), None

    total_msgs = len(valid_dt_df)

    # 1. 시간대별 (0시 ~ 23시)
    hours = valid_dt_df["dt"].dt.hour.astype(int)
    hourly_counts = hours.value_counts().reindex(range(24), fill_value=0)
    hourly_df = pd.DataFrame(
        {
            "hour": list(range(24)),
            "hour_label": [f"{h}시" for h in range(24)],
            "hour_range": [f"{h:02d}:00 ~ {h:02d}:59" for h in range(24)],
            "msg_count": hourly_counts.values,
        }
    )
    hourly_df["share_pct"] = (hourly_df["msg_count"] / total_msgs * 100).round(1)
    max_hour_cnt = int(hourly_df["msg_count"].max())
    hourly_df["bar_type"] = hourly_df["msg_count"].map(
        lambda c: "최다 시간대" if c == max_hour_cnt and max_hour_cnt > 0 else "일반 시간대"
    )

    # 시간 구간별 비중 (새벽 0~5시, 오전 6~11시, 오후 12~17시, 저녁/밤 18~23시)
    dawn_cnt = int(hourly_counts.loc[0:5].sum())
    morning_cnt = int(hourly_counts.loc[6:11].sum())
    afternoon_cnt = int(hourly_counts.loc[12:17].sum())
    evening_cnt = int(hourly_counts.loc[18:23].sum())
    worktime_cnt = int(hourly_counts.loc[9:17].sum())

    # 2. 요일별 (월요일 ~ 일요일)
    weekdays = valid_dt_df["dt"].dt.day_of_week.astype(int)
    weekday_counts = weekdays.value_counts().reindex(range(7), fill_value=0)
    weekday_df = pd.DataFrame(
        {
            "weekday_idx": list(range(7)),
            "weekday_ko": WEEKDAY_KO,
            "msg_count": weekday_counts.values,
        }
    )
    weekday_df["share_pct"] = (weekday_df["msg_count"] / total_msgs * 100).round(1)
    max_weekday_cnt = int(weekday_df["msg_count"].max())
    weekday_df["bar_type"] = weekday_df["msg_count"].map(
        lambda c: "최다 요일" if c == max_weekday_cnt and max_weekday_cnt > 0 else "일반 요일"
    )

    weekday_sum = int(weekday_counts.loc[0:4].sum())
    weekend_sum = int(weekday_counts.loc[5:6].sum())

    # 3. 월별 추이
    month_periods = valid_dt_df["dt"].dt.to_period("M")
    all_months = pd.period_range(month_periods.min(), month_periods.max(), freq="M")
    monthly_counts = month_periods.value_counts().reindex(all_months, fill_value=0)
    monthly_df = pd.DataFrame(
        {
            "month": [p.strftime("%Y-%m") for p in all_months],
            "month_ko": [f"{p.year}년 {p.month:02d}월" for p in all_months],
            "msg_count": monthly_counts.values,
        }
    )
    monthly_df["share_pct"] = (monthly_df["msg_count"] / total_msgs * 100).round(1)

    peak_hour_row = hourly_df.loc[hourly_df["msg_count"].idxmax()]
    quiet_hour_row = hourly_df.loc[hourly_df["msg_count"].idxmin()]
    peak_weekday_row = weekday_df.loc[weekday_df["msg_count"].idxmax()]
    quiet_weekday_row = weekday_df.loc[weekday_df["msg_count"].idxmin()]
    peak_month_row = monthly_df.loc[monthly_df["msg_count"].idxmax()]

    min_dt = valid_dt_df["dt"].min()
    max_dt = valid_dt_df["dt"].max()
    duration_days = max(1, int((max_dt.normalize() - min_dt.normalize()).days) + 1)
    active_days = max(1, int(valid_dt_df["dt"].dt.date.nunique()))

    summary = {
        "analyzed_count": total_msgs,
        "start_date": min_dt.strftime("%Y-%m-%d"),
        "end_date": max_dt.strftime("%Y-%m-%d"),
        "duration_days": duration_days,
        "active_days": active_days,
        "peak_hour_label": str(peak_hour_row["hour_label"]),
        "peak_hour_range": str(peak_hour_row["hour_range"]),
        "peak_hour_count": int(peak_hour_row["msg_count"]),
        "peak_hour_pct": float(peak_hour_row["share_pct"]),
        "quiet_hour_label": str(quiet_hour_row["hour_label"]),
        "quiet_hour_count": int(quiet_hour_row["msg_count"]),
        "dawn_pct": round(dawn_cnt / total_msgs * 100, 1),
        "morning_pct": round(morning_cnt / total_msgs * 100, 1),
        "afternoon_pct": round(afternoon_cnt / total_msgs * 100, 1),
        "evening_pct": round(evening_cnt / total_msgs * 100, 1),
        "worktime_pct": round(worktime_cnt / total_msgs * 100, 1),
        "peak_weekday": str(peak_weekday_row["weekday_ko"]),
        "peak_weekday_count": int(peak_weekday_row["msg_count"]),
        "peak_weekday_pct": float(peak_weekday_row["share_pct"]),
        "quiet_weekday": str(quiet_weekday_row["weekday_ko"]),
        "quiet_weekday_count": int(quiet_weekday_row["msg_count"]),
        "weekday_pct": round(weekday_sum / total_msgs * 100, 1),
        "weekend_pct": round(weekend_sum / total_msgs * 100, 1),
        "weekday_vs_weekend_daily_ratio": (
            round((weekday_sum / 5) / (weekend_sum / 2), 1) if weekend_sum > 0 else 0.0
        ),
        "total_months": len(monthly_df),
        "monthly_avg": int(round(total_msgs / len(monthly_df))),
        "peak_month": str(peak_month_row["month"]),
        "peak_month_ko": str(peak_month_row["month_ko"]),
        "peak_month_count": int(peak_month_row["msg_count"]),
    }

    return hourly_df, weekday_df, monthly_df, summary


@st.cache_data
def compute_word_and_laugh_statistics(
    df: pd.DataFrame,
    exclude_laugh_jamo: bool = True,
) -> tuple[dict[str, int], dict[str, list[tuple[str, int]]], pd.DataFrame, dict]:
    """자주 쓰는 단어(전체/참여자별)와 'ㅋ'·'ㅎ' 포함 메시지 횟수를 분석합니다."""
    work_df = df.copy()
    work_df["User_clean"] = work_df["User"].fillna("").astype(str).str.strip()
    valid_df = work_df[work_df["User_clean"] != ""].copy()

    if valid_df.empty:
        return {}, {}, pd.DataFrame(), {"filtered_msgs": 0, "total_tokens": 0}

    valid_df["Message_str"] = valid_df["Message"].fillna("").astype(str)

    # 'ㅋ' / 'ㅎ' 포함 메시지 횟수 집계 (참여자별)
    valid_df["has_k"] = valid_df["Message_str"].str.contains("ㅋ", regex=False)
    valid_df["has_h"] = valid_df["Message_str"].str.contains("ㅎ", regex=False)

    laugh_df = (
        valid_df.groupby("User_clean", as_index=False)
        .agg(
            total_msgs=("Message_str", "count"),
            k_count=("has_k", "sum"),
            h_count=("has_h", "sum"),
        )
        .sort_values("total_msgs", ascending=False)
        .reset_index(drop=True)
    )
    laugh_df["k_count"] = laugh_df["k_count"].astype(int)
    laugh_df["h_count"] = laugh_df["h_count"].astype(int)
    laugh_df["k_pct"] = (laugh_df["k_count"] / laugh_df["total_msgs"] * 100).round(1)
    laugh_df["h_pct"] = (laugh_df["h_count"] / laugh_df["total_msgs"] * 100).round(1)

    # 단어 빈도 추출 (시스템 메시지, URL, 숫자만 있는 메시지, 1글자 단어 제외)
    overall_counter: Counter[str] = Counter()
    user_counters: dict[str, Counter[str]] = {
        u: Counter() for u in laugh_df["User_clean"].tolist()
    }
    analyzed_msg_count = 0

    for user, raw_msg in zip(valid_df["User_clean"], valid_df["Message_str"]):
        msg = raw_msg.strip()
        if not msg:
            continue
        # 1) 시스템·미디어 메시지 제외 ("사진", "이모티콘", "동영상", "보이스톡" 등)
        if SYSTEM_MSG_RE.match(msg):
            continue
        # 2) URL 링크 제거
        cleaned = URL_RE.sub(" ", msg).strip()
        if not cleaned:
            continue
        # 3) 숫자만 있는 메시지 제외 (통화 시간, 날짜, 금액 숫자 등)
        if NUMBER_ONLY_MSG_RE.match(cleaned):
            continue

        analyzed_msg_count += 1
        for token in WORD_TOKEN_RE.findall(cleaned):
            # 4) 1글자 단어 제외
            if len(token) <= 1:
                continue
            # 순수 숫자 토큰 제외
            if token.isdigit():
                continue
            # 선택 옵션: 단순 웃음/울음 자모 반복(ㅋㅋ, ㅎㅎ, ㅠㅠ 등) 제외
            if exclude_laugh_jamo and LAUGH_CRY_JAMO_RE.match(token):
                continue

            overall_counter[token] += 1
            user_counters[user][token] += 1

    # 워드클라우드 및 TOP 20용 상위 200개 단어 딕셔너리
    top_overall_dict = dict(overall_counter.most_common(200))
    user_top10 = {
        user: counter.most_common(10) for user, counter in user_counters.items()
    }
    meta = {
        "analyzed_msgs": analyzed_msg_count,
        "unique_words": len(overall_counter),
        "total_tokens": sum(overall_counter.values()),
    }

    return top_overall_dict, user_top10, laugh_df, meta


@st.cache_data
def compute_reply_statistics(
    df: pd.DataFrame,
    exclude_bots: bool = True,
) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """같은 사람의 연속 메시지와 6시간 이상 공백(새 대화 시작)을 제외한 답장 속도를 분석합니다."""
    work_df = df.copy()
    work_df["dt"] = parse_kakao_datetime(work_df["Date"])
    work_df["User_clean"] = work_df["User"].fillna("").astype(str).str.strip()
    work_df["Message_str"] = work_df["Message"].fillna("").astype(str).str.strip()

    valid_df = work_df[(work_df["dt"].notna()) & (work_df["User_clean"] != "")].copy()
    detected_bots = sorted(
        u for u in valid_df["User_clean"].unique() if u.endswith("봇")
    )
    if exclude_bots and detected_bots:
        valid_df = valid_df[~valid_df["User_clean"].isin(detected_bots)].copy()

    if len(valid_df) < 2:
        return (
            pd.DataFrame(),
            pd.DataFrame(),
            {
                "detected_bots": detected_bots,
                "consecutive_excluded": 0,
                "new_conv_excluded": 0,
                "valid_replies": 0,
            },
        )

    # 시간순 안정 정렬 (같은 초 내 원래 순서 유지)
    valid_df = valid_df.sort_values("dt", kind="mergesort").reset_index(drop=True)
    valid_df["prev_user"] = valid_df["User_clean"].shift(1)
    valid_df["prev_dt"] = valid_df["dt"].shift(1)
    valid_df["prev_msg"] = valid_df["Message_str"].shift(1)
    valid_df["diff_sec"] = (valid_df["dt"] - valid_df["prev_dt"]).dt.total_seconds()

    after_first = valid_df.iloc[1:].copy()

    # 1) 같은 사람이 연속으로 보낸 메시지 제외
    consecutive_mask = after_first["User_clean"] == after_first["prev_user"]
    consecutive_excluded = int(consecutive_mask.sum())
    speaker_turns = after_first[~consecutive_mask].copy()

    # 2) 새로운 대화 시작 (6시간 이상 공백) 제외
    new_conv_mask = speaker_turns["diff_sec"] >= SIX_HOURS_SEC
    new_conv_excluded = int(new_conv_mask.sum())
    replies_df = speaker_turns[
        (speaker_turns["diff_sec"] >= 0) & (~new_conv_mask)
    ].copy()

    if replies_df.empty:
        return (
            pd.DataFrame(),
            pd.DataFrame(),
            {
                "detected_bots": detected_bots,
                "consecutive_excluded": consecutive_excluded,
                "new_conv_excluded": new_conv_excluded,
                "valid_replies": 0,
            },
        )

    replies_df["is_over_1h"] = replies_df["diff_sec"] >= ONE_HOUR_SEC

    user_reply_stats = (
        replies_df.groupby("User_clean", as_index=False)
        .agg(
            reply_count=("diff_sec", "count"),
            avg_sec=("diff_sec", "mean"),
            median_sec=("diff_sec", "median"),
            min_sec=("diff_sec", "min"),
            over_1h_count=("is_over_1h", "sum"),
        )
        .sort_values("avg_sec", ascending=True)
        .reset_index(drop=True)
    )
    user_reply_stats["over_1h_count"] = user_reply_stats["over_1h_count"].astype(int)
    user_reply_stats["avg_min"] = (user_reply_stats["avg_sec"] / 60.0).round(2)
    user_reply_stats["over_1h_pct"] = (
        user_reply_stats["over_1h_count"] / user_reply_stats["reply_count"] * 100
    ).round(1)
    user_reply_stats["avg_label"] = user_reply_stats["avg_sec"].map(format_duration_ko)
    user_reply_stats["median_label"] = user_reply_stats["median_sec"].map(
        format_duration_ko
    )

    reply_events = replies_df[
        ["dt", "Date", "prev_user", "prev_msg", "User_clean", "Message_str", "diff_sec"]
    ].copy()

    meta = {
        "detected_bots": detected_bots,
        "consecutive_excluded": consecutive_excluded,
        "new_conv_excluded": new_conv_excluded,
        "valid_replies": len(replies_df),
    }
    return user_reply_stats, reply_events, meta


@st.cache_data
def generate_wordcloud_png(word_freq: dict[str, int], font_path: str | None) -> bytes:
    """단어 빈도 딕셔너리로부터 한글 워드클라우드 PNG 바이트를 생성합니다."""
    wc = WordCloud(
        font_path=font_path,
        width=1100,
        height=680,
        background_color="white",
        max_words=120,
        colormap="viridis",
        prefer_horizontal=0.92,
        relative_scaling=0.45,
        margin=12,
        random_state=42,
    ).generate_from_frequencies(word_freq)

    buf = BytesIO()
    wc.to_image().save(buf, format="PNG")
    return buf.getvalue()


def style_bar_figure(fig, y_max: float, y_title: str, corner_radius: int = 8):
    """세로형 Plotly 막대 차트에 공통 스타일을 적용합니다."""
    fig.update_traces(
        marker_cornerradius=corner_radius,
        marker_line_width=0,
        textposition="outside",
        cliponaxis=False,
    )
    fig.update_layout(
        showlegend=False,
        plot_bgcolor="rgba(0,0,0,0)",
        paper_bgcolor="rgba(0,0,0,0)",
        margin=dict(t=50, b=30, l=20, r=20),
        xaxis=dict(
            title="",
            tickfont=dict(size=13),
            showgrid=False,
        ),
        yaxis=dict(
            title=y_title,
            range=[0, y_max * 1.18 if y_max > 0 else 10],
            showgrid=True,
            gridcolor="rgba(148, 163, 184, 0.2)",
            gridwidth=1,
            zeroline=False,
        ),
        hoverlabel=dict(font_size=13),
    )
    return fig


def build_horizontal_word_chart(
    word_counts: list[tuple[str, int]],
    title: str,
    bar_color: str = "#3B82F6",
    height: int = 420,
) -> go.Figure:
    """단어 빈도 리스트를 가로형 Plotly 막대그래프로 생성합니다."""
    # 1위가 상단에 오도록 역순 배치
    reversed_items = list(reversed(word_counts))
    words = [w for w, _ in reversed_items]
    counts = [c for _, c in reversed_items]
    max_cnt = max(counts) if counts else 10

    fig = go.Figure(
        go.Bar(
            x=counts,
            y=words,
            orientation="h",
            marker_color=bar_color,
            marker_cornerradius=6,
            text=[f"{c:,}회" for c in counts],
            textposition="outside",
            cliponaxis=False,
            hovertemplate="<b>%{y}</b><br>사용 횟수: %{x:,}회<extra></extra>",
        )
    )
    fig.update_layout(
        title=title,
        height=height,
        showlegend=False,
        plot_bgcolor="rgba(0,0,0,0)",
        paper_bgcolor="rgba(0,0,0,0)",
        margin=dict(t=45, b=25, l=15, r=55),
        xaxis=dict(
            title="사용 횟수 (회)",
            range=[0, max_cnt * 1.22],
            showgrid=True,
            gridcolor="rgba(148, 163, 184, 0.2)",
            zeroline=False,
        ),
        yaxis=dict(
            title="",
            tickfont=dict(size=13),
            showgrid=False,
        ),
        hoverlabel=dict(font_size=13),
    )
    return fig


# =========================================================
# 사이드바 구성 (제목/설명 · 파일 업로드 · 기본 정보 · 사용 방법)
# =========================================================
with st.sidebar:
    st.markdown(
        '<div style="padding: 14px 16px; border-radius: 14px; '
        "background: linear-gradient(135deg, rgba(254, 229, 0, 0.28), rgba(59, 130, 246, 0.14)); "
        'border: 1px solid rgba(245, 158, 11, 0.35); margin-bottom: 14px;">'
        '<div style="font-size: 1.25rem; font-weight: 800; margin-bottom: 4px;">'
        "💬 카카오톡 대화 분석기</div>"
        '<div style="font-size: 0.86rem; opacity: 0.85; line-height: 1.45;">'
        "대화 내보내기 CSV 파일을 업로드해 참여자 통계, 시간 패턴, 단어, 답장 속도를 한눈에 분석하세요."
        "</div></div>",
        unsafe_allow_html=True,
    )

    uploaded_file = st.file_uploader(
        "📂 카카오톡 CSV 파일 업로드",
        type=["csv"],
        help="Date, User, Message 칼럼이 포함된 카카오톡 대화 내보내기 CSV 파일을 선택하세요.",
    )

    sidebar_info_slot = st.container()

    st.divider()
    st.markdown("#### 📖 사용 방법 안내")
    st.markdown(
        "1. 카카오톡 채팅방 우측 상단 메뉴(`≡`) → **대화 내용 내보내기(CSV)**로 파일을 저장합니다.\n"
        "2. 위 **CSV 파일 업로드** 영역에 파일을 끌어다 놓거나 선택합니다.\n"
        "3. 우측 메인 화면의 **4개 탭**(`📊 기본 통계` · `⏰ 시간 분석` · `🔤 단어 분석` · `⚡ 답장 속도`)을 전환하며 분석 결과를 확인합니다."
    )

# =========================================================
# 메인 화면 (탭과 분석 결과만 깔끔하게 표시)
# =========================================================
if uploaded_file is not None:
    try:
        df = load_csv(uploaded_file.getvalue())
    except Exception as e:
        st.error(f"CSV 파일을 불러오는 중 오류가 발생했습니다: {e}")
        st.stop()

    missing_columns = [col for col in REQUIRED_COLUMNS if col not in df.columns]
    if missing_columns:
        st.error(
            f"필수 칼럼이 누락되었습니다: {', '.join(missing_columns)}\n\n"
            f"현재 파일 칼럼: {', '.join(df.columns)}"
        )
        st.stop()

    df = df[REQUIRED_COLUMNS]
    stats_df, longest_info, system_message_count = compute_user_statistics(df)
    hourly_df, weekday_df, monthly_df, time_summary = compute_time_statistics(df)
    participants = stats_df["User_clean"].tolist() if not stats_df.empty else []

    color_map = {
        user: CHART_PALETTE[i % len(CHART_PALETTE)]
        for i, user in enumerate(participants)
    }

    total_chars_all = int(stats_df["total_chars"].sum()) if not stats_df.empty else 0
    total_valid_msgs = int(stats_df["msg_count"].sum()) if not stats_df.empty else 0
    overall_avg_len = (
        round(total_chars_all / total_valid_msgs, 1) if total_valid_msgs > 0 else 0.0
    )

    if time_summary is not None:
        duration_days = int(time_summary["duration_days"])
        active_days = int(time_summary["active_days"])
        period_str = f"{time_summary['start_date']} ~ {time_summary['end_date']}"
    else:
        duration_days = 1
        active_days = 1
        period_str = "날짜 정보 없음"

    daily_avg_msgs = len(df) / duration_days
    active_daily_avg = len(df) / active_days

    # 사이드바에 업로드된 파일 기본 정보 표시 (메시지 수, 참여자 이름, 기간)
    with sidebar_info_slot:
        st.divider()
        st.markdown("#### 📌 업로드된 대화 정보")
        participant_pills = (
            " ".join(
                f'<span style="display:inline-block; padding:2px 9px; margin:2px 3px 2px 0; '
                f"border-radius:999px; background:{color_map.get(p, '#3B82F6')}22; "
                f"border:1px solid {color_map.get(p, '#3B82F6')}66; "
                f'font-size:0.8rem; font-weight:600;">{html.escape(p)}</span>'
                for p in participants
            )
            if participants
            else "없음"
        )
        st.markdown(
            '<div style="padding: 12px 14px; border-radius: 12px; '
            "background: rgba(148, 163, 184, 0.09); "
            'border: 1px solid rgba(148, 163, 184, 0.25); font-size: 0.88rem; line-height: 1.65;">'
            f"<div>📄 <b>파일</b>: {html.escape(uploaded_file.name)}</div>"
            f"<div>💬 <b>메시지 수</b>: <b>{len(df):,}개</b></div>"
            f"<div>🗓️ <b>대화 기간</b>: {html.escape(period_str)} ({duration_days:,}일)</div>"
            f'<div style="margin-top: 6px;">👥 <b>참여자 ({len(participants)}명)</b>:<br>{participant_pills}</div>'
            "</div>",
            unsafe_allow_html=True,
        )

    tab_basic, tab_time, tab_word, tab_reply = st.tabs(
        [
            "📊 기본 통계",
            "⏰ 시간 분석",
            "🔤 단어 분석",
            "⚡ 답장 속도",
        ]
    )

    # =========================================================
    # 탭 1. 📊 기본 통계 (대시보드 스타일)
    # =========================================================
    with tab_basic:
        # 1) 핵심 KPI 메트릭 카드 (st.metric + st.columns 가로 배치)
        kpi_c1, kpi_c2, kpi_c3, kpi_c4 = st.columns(4)
        with kpi_c1:
            st.metric(
                label="💬 전체 메시지 수",
                value=f"{len(df):,}개",
                delta=f"유효 대화 {total_valid_msgs:,}개",
                delta_color="off",
            )
        with kpi_c2:
            st.metric(
                label="🗓️ 대화 기간",
                value=f"{duration_days:,}일",
                delta=period_str,
                delta_color="off",
            )
        with kpi_c3:
            st.metric(
                label="📆 일평균 메시지 수",
                value=f"{daily_avg_msgs:,.1f}개/일",
                delta=f"대화일({active_days:,}일) 평균 {active_daily_avg:,.1f}개",
                delta_color="off",
            )
        with kpi_c4:
            st.metric(
                label="📏 평균 메시지 길이",
                value=f"{overall_avg_len:,.1f}자",
                delta=f"참여자 {len(participants):,}명 · 총 {total_chars_all:,}자",
                delta_color="off",
            )

        if system_message_count > 0:
            st.caption(
                f"※ 발신자가 비어 있는 시스템/삭제 메시지 {system_message_count:,}건은 참여자별 통계에서 제외되었습니다."
            )

        # 2) 참여자별 통계 대시보드 카드 (색상 강조 & 가로 나란히 배치)
        if not stats_df.empty:
            st.markdown("#### 👥 참여자별 프로필 카드")
            rank_medals = ["🥇 1위", "🥈 2위", "🥉 3위"]
            cols_per_row = min(4, max(1, len(stats_df)))

            for start_idx in range(0, len(stats_df), cols_per_row):
                chunk = stats_df.iloc[start_idx : start_idx + cols_per_row]
                card_cols = st.columns(cols_per_row)
                for col_offset, (_, row) in enumerate(chunk.iterrows()):
                    rank_num = start_idx + col_offset
                    rank_badge = (
                        rank_medals[rank_num]
                        if rank_num < len(rank_medals)
                        else f"#{rank_num + 1}위"
                    )
                    u_name = str(row["User_clean"])
                    accent = color_map.get(u_name, "#3B82F6")
                    u_cnt = int(row["msg_count"])
                    u_pct = float(row["share_pct"])
                    u_chars = int(row["total_chars"])
                    u_avg = float(row["avg_len_round"])
                    u_max = int(row["max_len"])
                    u_daily = u_cnt / duration_days

                    with card_cols[col_offset]:
                        card_html = (
                            f'<div style="border-radius: 14px; padding: 16px 18px; margin-bottom: 12px; '
                            f"border: 1px solid rgba(148, 163, 184, 0.25); border-top: 5px solid {accent}; "
                            f"background: linear-gradient(160deg, {accent}12, rgba(148, 163, 184, 0.03)); "
                            f'box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);">'
                            f'<div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">'
                            f'<span style="font-size:1.12rem; font-weight:800;">{html.escape(u_name)}</span>'
                            f'<span style="padding:2px 9px; border-radius:999px; font-size:0.78rem; font-weight:700; '
                            f'background:{accent}24; color:{accent}; border:1px solid {accent}55;">{rank_badge}</span>'
                            f"</div>"
                            f'<div style="font-size:1.45rem; font-weight:800; color:{accent}; margin-bottom:4px;">'
                            f'{u_cnt:,}개 <span style="font-size:0.88rem; font-weight:600; opacity:0.8;">({u_pct:.1f}%)</span>'
                            f"</div>"
                            f'<div style="width:100%; height:7px; border-radius:999px; background:rgba(148,163,184,0.2); margin-bottom:12px; overflow:hidden;">'
                            f'<div style="width:{min(100.0, u_pct):.1f}%; height:100%; border-radius:999px; background:{accent};"></div>'
                            f"</div>"
                            f'<div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; font-size:0.84rem; line-height:1.45;">'
                            f'<div style="padding:7px 9px; border-radius:8px; background:rgba(148,163,184,0.08);">'
                            f'<div style="opacity:0.72;">총 글자수</div><div style="font-weight:700;">{u_chars:,}자</div></div>'
                            f'<div style="padding:7px 9px; border-radius:8px; background:rgba(148,163,184,0.08);">'
                            f'<div style="opacity:0.72;">평균 길이</div><div style="font-weight:700;">{u_avg:,.1f}자</div></div>'
                            f'<div style="padding:7px 9px; border-radius:8px; background:rgba(148,163,184,0.08);">'
                            f'<div style="opacity:0.72;">일평균 대화</div><div style="font-weight:700;">{u_daily:,.1f}개/일</div></div>'
                            f'<div style="padding:7px 9px; border-radius:8px; background:rgba(148,163,184,0.08);">'
                            f'<div style="opacity:0.72;">최장 메시지</div><div style="font-weight:700;">{u_max:,}자</div></div>'
                            f"</div></div>"
                        )
                        st.markdown(card_html, unsafe_allow_html=True)

            st.divider()
            st.markdown("#### 📈 참여자별 비교 차트")

            msg_chart_df = stats_df.copy()
            msg_chart_df["label"] = msg_chart_df.apply(
                lambda r: f"{int(r['msg_count']):,}개 ({r['share_pct']:.1f}%)", axis=1
            )
            fig_msg = px.bar(
                msg_chart_df,
                x="User_clean",
                y="msg_count",
                color="User_clean",
                color_discrete_map=color_map,
                text="label",
                custom_data=["share_pct", "total_chars", "avg_len_round"],
                title="참여자별 메시지 개수",
            )
            fig_msg.update_traces(
                hovertemplate=(
                    "<b>%{x}</b><br>"
                    "메시지 개수: %{y:,}개 (%{customdata[0]:.1f}%)<br>"
                    "총 글자수: %{customdata[1]:,}자<br>"
                    "평균 길이: %{customdata[2]:.1f}자"
                    "<extra></extra>"
                )
            )
            fig_msg = style_bar_figure(
                fig_msg,
                y_max=float(msg_chart_df["msg_count"].max()),
                y_title="메시지 개수 (개)",
            )
            st.plotly_chart(fig_msg, width="stretch", key="chart_user_msg")

            c_left, c_right = st.columns(2)

            with c_left:
                chars_df = stats_df.sort_values("total_chars", ascending=False).copy()
                chars_df["label"] = chars_df["total_chars"].map(lambda v: f"{int(v):,}자")
                fig_chars = px.bar(
                    chars_df,
                    x="User_clean",
                    y="total_chars",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="label",
                    title="참여자별 총 글자수",
                )
                fig_chars.update_traces(
                    hovertemplate="<b>%{x}</b><br>총 글자수: %{y:,}자<extra></extra>"
                )
                fig_chars = style_bar_figure(
                    fig_chars,
                    y_max=float(chars_df["total_chars"].max()),
                    y_title="총 글자수 (자)",
                )
                st.plotly_chart(fig_chars, width="stretch", key="chart_user_chars")

            with c_right:
                avg_df = stats_df.sort_values("avg_len", ascending=False).copy()
                avg_df["label"] = avg_df["avg_len_round"].map(lambda v: f"{v:,.1f}자")
                fig_avg = px.bar(
                    avg_df,
                    x="User_clean",
                    y="avg_len_round",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="label",
                    title="참여자별 평균 메시지 길이",
                )
                fig_avg.update_traces(
                    hovertemplate="<b>%{x}</b><br>평균 메시지 길이: %{y:.1f}자<extra></extra>"
                )
                fig_avg = style_bar_figure(
                    fig_avg,
                    y_max=max(float(avg_df["avg_len_round"].max()), overall_avg_len),
                    y_title="평균 길이 (자)",
                )
                fig_avg.add_hline(
                    y=overall_avg_len,
                    line_dash="dot",
                    line_color="rgba(148, 163, 184, 0.8)",
                    annotation_text=f"전체 평균 {overall_avg_len:.1f}자",
                    annotation_position="top right",
                )
                st.plotly_chart(fig_avg, width="stretch", key="chart_user_avg")

            if longest_info is not None:
                st.divider()
                st.markdown("#### 🏆 가장 긴 메시지 기록")
                with st.container(border=True):
                    l_col1, l_col2, l_col3 = st.columns(3)
                    with l_col1:
                        st.metric("👤 보낸 사람", longest_info["user"])
                    with l_col2:
                        st.metric("📏 메시지 길이", f"{longest_info['length']:,}자")
                    with l_col3:
                        st.metric("🕒 보낸 일시", longest_info["date"])

                    st.markdown("**메시지 내용**")
                    escaped_msg = html.escape(longest_info["message"])
                    st.markdown(
                        f'<div style="max-height: 300px; overflow-y: auto; padding: 14px 16px; '
                        f'border-radius: 8px; background: rgba(148, 163, 184, 0.1); '
                        f'border: 1px solid rgba(148, 163, 184, 0.25); '
                        f'white-space: pre-wrap; word-break: break-word; '
                        f'font-family: monospace; font-size: 0.9rem; line-height: 1.55;">'
                        f"{escaped_msg}</div>",
                        unsafe_allow_html=True,
                    )

        st.divider()
        with st.expander("📋 원본 데이터 미리보기 (처음 10개 행)", expanded=True):
            preview_df = df.head(10).fillna("")
            st.dataframe(preview_df, hide_index=False, width="stretch")

    # =========================================================
    # 탭 2. ⏰ 시간 분석
    # =========================================================
    with tab_time:
        st.markdown("### ⏰ 시간대별 · 요일별 · 월별 대화 분석")
        if time_summary is not None:
            st.caption(
                f"🗓️ 분석 기간: {time_summary['start_date']} ~ {time_summary['end_date']} "
                f"(유효 날짜 메시지 {time_summary['analyzed_count']:,}개 기준)"
            )

            with st.container(border=True):
                t_col1, t_col2, t_col3 = st.columns(3)
                with t_col1:
                    st.metric(
                        label="🔥 대화가 가장 활발한 시간대",
                        value=f"{time_summary['peak_hour_label']} ({time_summary['peak_hour_range']})",
                        delta=f"{time_summary['peak_hour_count']:,}개 ({time_summary['peak_hour_pct']:.1f}%)",
                        delta_color="off",
                    )
                with t_col2:
                    st.metric(
                        label="📅 대화가 가장 활발한 요일",
                        value=time_summary["peak_weekday"],
                        delta=f"{time_summary['peak_weekday_count']:,}개 ({time_summary['peak_weekday_pct']:.1f}%)",
                        delta_color="off",
                    )
                with t_col3:
                    st.metric(
                        label="📈 대화가 가장 활발했던 달",
                        value=time_summary["peak_month_ko"],
                        delta=f"{time_summary['peak_month_count']:,}개",
                        delta_color="off",
                    )

            hourly_colors = [
                "#F59E0B" if t == "최다 시간대" else "#3B82F6"
                for t in hourly_df["bar_type"]
            ]
            hourly_labels = [
                f"{int(v):,}" if v > 0 else "" for v in hourly_df["msg_count"]
            ]
            fig_hourly = go.Figure(
                go.Bar(
                    x=hourly_df["hour_label"],
                    y=hourly_df["msg_count"],
                    marker_color=hourly_colors,
                    text=hourly_labels,
                    textfont=dict(size=11),
                    customdata=hourly_df[["hour_range", "share_pct"]],
                    hovertemplate=(
                        "<b>%{x} (%{customdata[0]})</b><br>"
                        "메시지 수: %{y:,}개<br>"
                        "비율: %{customdata[1]:.1f}%"
                        "<extra></extra>"
                    ),
                )
            )
            fig_hourly.update_layout(title="🕒 시간대별 메시지 분포 (0시 ~ 23시)")
            fig_hourly = style_bar_figure(
                fig_hourly,
                y_max=float(hourly_df["msg_count"].max()),
                y_title="메시지 개수 (개)",
                corner_radius=6,
            )
            st.plotly_chart(fig_hourly, width="stretch", key="chart_hourly")

            w_col, m_col = st.columns([1, 1.4])

            with w_col:
                weekday_colors = [
                    "#F59E0B" if t == "최다 요일" else "#10B981"
                    for t in weekday_df["bar_type"]
                ]
                weekday_labels = [
                    f"{int(cnt):,}개<br>({pct:.1f}%)" if cnt > 0 else "0개"
                    for cnt, pct in zip(weekday_df["msg_count"], weekday_df["share_pct"])
                ]
                fig_weekday = go.Figure(
                    go.Bar(
                        x=weekday_df["weekday_ko"],
                        y=weekday_df["msg_count"],
                        marker_color=weekday_colors,
                        text=weekday_labels,
                        textfont=dict(size=11),
                        customdata=weekday_df[["share_pct"]],
                        hovertemplate=(
                            "<b>%{x}</b><br>"
                            "메시지 수: %{y:,}개<br>"
                            "비율: %{customdata[0]:.1f}%"
                            "<extra></extra>"
                        ),
                    )
                )
                fig_weekday.update_layout(title="📆 요일별 메시지 분포 (월 ~ 일)")
                fig_weekday = style_bar_figure(
                    fig_weekday,
                    y_max=float(weekday_df["msg_count"].max()) * 1.06,
                    y_title="메시지 개수 (개)",
                    corner_radius=8,
                )
                st.plotly_chart(fig_weekday, width="stretch", key="chart_weekday")

            with m_col:
                fig_monthly = go.Figure()
                fig_monthly.add_trace(
                    go.Scatter(
                        x=monthly_df["month"],
                        y=monthly_df["msg_count"],
                        mode="lines+markers",
                        name="월별 메시지",
                        line=dict(color="#8B5CF6", width=3, shape="spline", smoothing=0.5),
                        marker=dict(
                            size=7,
                            color="#8B5CF6",
                            line=dict(width=1.5, color="#FFFFFF"),
                        ),
                        fill="tozeroy",
                        fillcolor="rgba(139, 92, 246, 0.12)",
                        customdata=monthly_df[["month_ko", "share_pct"]],
                        hovertemplate=(
                            "<b>%{customdata[0]}</b><br>"
                            "메시지 수: %{y:,}개 (%{customdata[1]:.1f}%)"
                            "<extra></extra>"
                        ),
                    )
                )

                peak_m_idx = monthly_df["msg_count"].idxmax()
                peak_m_row = monthly_df.loc[peak_m_idx]
                fig_monthly.add_trace(
                    go.Scatter(
                        x=[peak_m_row["month"]],
                        y=[peak_m_row["msg_count"]],
                        mode="markers+text",
                        name="최다 대화 월",
                        marker=dict(
                            size=12,
                            color="#F59E0B",
                            line=dict(width=2, color="#FFFFFF"),
                        ),
                        text=[f"최다 {int(peak_m_row['msg_count']):,}개"],
                        textposition="top center",
                        hoverinfo="skip",
                    )
                )

                y_max_month = float(monthly_df["msg_count"].max())
                fig_monthly.update_layout(
                    title="📈 월별 메시지 추이",
                    showlegend=False,
                    hovermode="x",
                    plot_bgcolor="rgba(0,0,0,0)",
                    paper_bgcolor="rgba(0,0,0,0)",
                    margin=dict(t=50, b=30, l=20, r=20),
                    xaxis=dict(
                        title="",
                        type="category",
                        nticks=12,
                        tickangle=-30 if len(monthly_df) > 10 else 0,
                        tickfont=dict(size=11),
                        showgrid=False,
                    ),
                    yaxis=dict(
                        title="메시지 개수 (개)",
                        range=[0, y_max_month * 1.18 if y_max_month > 0 else 10],
                        showgrid=True,
                        gridcolor="rgba(148, 163, 184, 0.2)",
                        gridwidth=1,
                        zeroline=False,
                    ),
                    hoverlabel=dict(font_size=13),
                )
                st.plotly_chart(fig_monthly, width="stretch", key="chart_monthly")

            day_pattern_desc = (
                f"평일(월~금) 대화가 전체의 **{time_summary['weekday_pct']:.1f}%**로 주말(**{time_summary['weekend_pct']:.1f}%**)보다 훨씬 높으며, "
                f"요일당 평균 대화량도 평일이 주말의 약 **{time_summary['weekday_vs_weekend_daily_ratio']:.1f}배**에 달하는 전형적인 **평일 일과 중심 대화방**입니다."
                if time_summary["weekday_vs_weekend_daily_ratio"] >= 1.3
                else f"평일(**{time_summary['weekday_pct']:.1f}%**)과 주말(**{time_summary['weekend_pct']:.1f}%**)에 고르게 대화가 이어지는 패턴입니다."
            )
            with st.container(border=True):
                st.markdown("#### 💡 시간대별 차트 해석 요약")
                st.markdown(
                    f"- **시간대 패턴**: 일과 시간대(09~17시)에 전체 대화의 **{time_summary['worktime_pct']:.1f}%**가 집중되어 있습니다. "
                    f"구간별로는 **오후(12~17시) {time_summary['afternoon_pct']:.1f}%**, **오전(06~11시) {time_summary['morning_pct']:.1f}%**, "
                    f"**저녁·밤(18~23시) {time_summary['evening_pct']:.1f}%**, **새벽(00~05시) {time_summary['dawn_pct']:.1f}%** 순이며, "
                    f"**{time_summary['peak_hour_label']}**에 대화가 가장 활발하고 **{time_summary['quiet_hour_label']}**({time_summary['quiet_hour_count']:,}개)에 가장 조용합니다.\n"
                    f"- **요일 패턴**: {day_pattern_desc} 가장 활발한 요일은 **{time_summary['peak_weekday']}**({time_summary['peak_weekday_count']:,}개), "
                    f"가장 한산한 요일은 **{time_summary['quiet_weekday']}**({time_summary['quiet_weekday_count']:,}개)입니다.\n"
                    f"- **월별 추이**: 총 **{time_summary['total_months']}개월** 동안 월평균 약 **{time_summary['monthly_avg']:,}개**의 메시지를 주고받았으며, "
                    f"**{time_summary['peak_month_ko']}**에 **{time_summary['peak_month_count']:,}개**로 최고치를 기록했습니다."
                )
        else:
            st.warning("Date 칼럼에서 유효한 날짜/시간 데이터를 파싱할 수 없습니다.")

    # =========================================================
    # 탭 3. 🔤 단어 분석
    # =========================================================
    with tab_word:
        st.markdown("### 🔤 자주 쓰는 단어 & 워드클라우드 분석")
        st.caption(
            "🧹 제외 기준 적용 완료: 1글자 단어 · 시스템/미디어 메시지(사진, 이모티콘, 동영상, 보이스톡 등) · URL 링크 · 숫자만 있는 메시지(통화 시간 등)"
        )

        exclude_laugh_jamo = st.checkbox(
            "단어 순위·워드클라우드에서 단순 웃음/울음 자모 반복(ㅋㅋ, ㅎㅎ, ㅠㅠ 등) 제외",
            value=True,
            help="체크 해제 시 'ㅋㅋ', 'ㅋㅋㅋ' 같은 자모 표현도 자주 쓰는 단어 순위와 워드클라우드에 포함됩니다.",
        )

        top_overall_dict, user_top10, laugh_df, word_meta = (
            compute_word_and_laugh_statistics(
                df,
                exclude_laugh_jamo=exclude_laugh_jamo,
            )
        )

        if top_overall_dict:
            font_path, font_label = get_korean_font_path()
            st.caption(
                f"분석 대상 텍스트 메시지: {word_meta['analyzed_msgs']:,}개 · "
                f"추출된 총 단어 수: {word_meta['total_tokens']:,}개 (고유 단어 {word_meta['unique_words']:,}개) · "
                f"워드클라우드 폰트: {font_label}"
            )

            wc_left, wc_right = st.columns([1.05, 1])

            with wc_left:
                top20_items = list(top_overall_dict.items())[:20]
                fig_top20 = build_horizontal_word_chart(
                    top20_items,
                    title="🏆 전체 메시지 자주 쓰는 단어 TOP 20",
                    bar_color="#3B82F6",
                    height=580,
                )
                st.plotly_chart(fig_top20, width="stretch", key="chart_word_top20")

            with wc_right:
                st.markdown("##### ☁️ 전체 대화 워드클라우드")
                try:
                    wc_png = generate_wordcloud_png(top_overall_dict, font_path)
                    st.image(wc_png, width="stretch")
                except Exception as e:
                    st.error(f"워드클라우드 생성 중 오류가 발생했습니다: {e}")

            st.divider()

            st.markdown("#### 👤 참여자별 자주 쓰는 단어 TOP 10")
            active_word_users = [u for u in participants if user_top10.get(u)]
            if len(active_word_users) > 6:
                selected_users = st.multiselect(
                    "비교할 참여자를 선택하세요",
                    options=active_word_users,
                    default=active_word_users[:4],
                )
            else:
                selected_users = active_word_users

            if selected_users:
                u_cols = st.columns(2)
                for idx, user in enumerate(selected_users):
                    with u_cols[idx % 2]:
                        u_words = user_top10[user]
                        fig_u = build_horizontal_word_chart(
                            u_words,
                            title=f"💬 {user}님의 자주 쓰는 단어 TOP 10",
                            bar_color=color_map.get(user, "#3B82F6"),
                            height=380,
                        )
                        st.plotly_chart(
                            fig_u,
                            width="stretch",
                            key=f"chart_word_user_{idx}",
                        )
        else:
            st.warning("조건을 만족하는 분석 가능한 단어가 없습니다.")

        if not laugh_df.empty:
            st.divider()
            st.markdown("#### 😄 'ㅋ' vs 'ㅎ' 포함 메시지 횟수 비교")

            total_k_msgs = int(laugh_df["k_count"].sum())
            total_h_msgs = int(laugh_df["h_count"].sum())
            top_k_row = laugh_df.loc[laugh_df["k_count"].idxmax()]
            top_h_row = laugh_df.loc[laugh_df["h_count"].idxmax()]

            lk_col1, lk_col2, lk_col3, lk_col4 = st.columns(4)
            with lk_col1:
                st.metric("🤣 전체 'ㅋ' 포함 메시지", f"{total_k_msgs:,}회")
            with lk_col2:
                st.metric(
                    "👑 'ㅋ' 최다 사용자",
                    str(top_k_row["User_clean"]) if top_k_row["k_count"] > 0 else "-",
                    delta=f"{int(top_k_row['k_count']):,}회 ({top_k_row['k_pct']:.1f}%)",
                    delta_color="off",
                )
            with lk_col3:
                st.metric("😊 전체 'ㅎ' 포함 메시지", f"{total_h_msgs:,}회")
            with lk_col4:
                st.metric(
                    "👑 'ㅎ' 최다 사용자",
                    str(top_h_row["User_clean"]) if top_h_row["h_count"] > 0 else "-",
                    delta=f"{int(top_h_row['h_count']):,}회 ({top_h_row['h_pct']:.1f}%)",
                    delta_color="off",
                )

            k_col, h_col = st.columns(2)

            with k_col:
                k_sorted = laugh_df.sort_values("k_count", ascending=False).copy()
                k_sorted["label"] = k_sorted.apply(
                    lambda r: f"{int(r['k_count']):,}회 ({r['k_pct']:.1f}%)", axis=1
                )
                fig_k = px.bar(
                    k_sorted,
                    x="User_clean",
                    y="k_count",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="label",
                    custom_data=["k_pct", "total_msgs"],
                    title="'ㅋ' 포함된 메시지 횟수 비교 (ㅋㅋ, ㅋㅋㅋ 등)",
                )
                fig_k.update_traces(
                    hovertemplate=(
                        "<b>%{x}</b><br>"
                        "'ㅋ' 포함 메시지: %{y:,}회<br>"
                        "본인 메시지 중 비율: %{customdata[0]:.1f}% (총 %{customdata[1]:,}개)"
                        "<extra></extra>"
                    )
                )
                fig_k = style_bar_figure(
                    fig_k,
                    y_max=float(k_sorted["k_count"].max()),
                    y_title="메시지 횟수 (회)",
                )
                st.plotly_chart(fig_k, width="stretch", key="chart_laugh_k")

            with h_col:
                h_sorted = laugh_df.sort_values("h_count", ascending=False).copy()
                h_sorted["label"] = h_sorted.apply(
                    lambda r: f"{int(r['h_count']):,}회 ({r['h_pct']:.1f}%)", axis=1
                )
                fig_h = px.bar(
                    h_sorted,
                    x="User_clean",
                    y="h_count",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="label",
                    custom_data=["h_pct", "total_msgs"],
                    title="'ㅎ' 포함된 메시지 횟수 비교 (ㅎ, ㅎㅎ 등)",
                )
                fig_h.update_traces(
                    hovertemplate=(
                        "<b>%{x}</b><br>"
                        "'ㅎ' 포함 메시지: %{y:,}회<br>"
                        "본인 메시지 중 비율: %{customdata[0]:.1f}% (총 %{customdata[1]:,}개)"
                        "<extra></extra>"
                    )
                )
                fig_h = style_bar_figure(
                    fig_h,
                    y_max=float(h_sorted["h_count"].max()),
                    y_title="메시지 횟수 (회)",
                )
                st.plotly_chart(fig_h, width="stretch", key="chart_laugh_h")

    # =========================================================
    # 탭 4. ⚡ 답장 속도
    # =========================================================
    with tab_reply:
        st.markdown("### ⚡ 답장 속도 & 읽씹(미답장 지연) 분석")
        st.caption(
            "⏱️ 계산 기준: 같은 사람의 연속 메시지는 제외하고, 6시간 이상 대화 공백은 '새로운 대화 시작'으로 간주하여 답장 시간 계산에서 제외합니다."
        )

        has_bot_account = any(u.endswith("봇") for u in participants)
        if has_bot_account:
            exclude_bots_opt = st.checkbox(
                "🤖 자동 응답 봇 계정(뉴스봇 등) 답장 속도 분석에서 제외",
                value=True,
            )
        else:
            exclude_bots_opt = False

        user_reply_stats, reply_events, reply_meta = compute_reply_statistics(
            df,
            exclude_bots=exclude_bots_opt,
        )

        if not user_reply_stats.empty:
            st.caption(
                f"유효 답장 분석 건수: {reply_meta['valid_replies']:,}건 "
                f"(연속 메시지 {reply_meta['consecutive_excluded']:,}건 · "
                f"6시간 이상 새 대화 시작 {reply_meta['new_conv_excluded']:,}건 제외)"
            )

            reply_users = user_reply_stats["User_clean"].tolist()
            default_me_options = [u for u in participants if u in reply_users]
            sel_col, _ = st.columns([1, 2])
            with sel_col:
                selected_me = st.selectbox(
                    "🙋 기준 참여자('나') 선택",
                    options=default_me_options,
                    help="선택한 참여자가 상대방 메시지 이후 답장하는 데 걸린 평균 시간을 확인합니다.",
                )

            me_row = user_reply_stats[
                user_reply_stats["User_clean"] == selected_me
            ].iloc[0]
            me_events = reply_events[reply_events["User_clean"] == selected_me]

            with st.container(border=True):
                st.markdown(f"#### 🎯 **{html.escape(selected_me)}**님의 답장 속도 요약")
                me_c1, me_c2, me_c3, me_c4 = st.columns(4)
                with me_c1:
                    st.metric(
                        "⏱️ 상대 메시지 후 평균 답장 시간",
                        str(me_row["avg_label"]),
                    )
                with me_c2:
                    st.metric(
                        "⚡ 평소 체감(중앙값) 답장 시간",
                        str(me_row["median_label"]),
                    )
                with me_c3:
                    st.metric(
                        "💬 총 유효 답장 횟수",
                        f"{int(me_row['reply_count']):,}회",
                    )
                with me_c4:
                    st.metric(
                        "🙈 1시간 이상 미답장(읽씹)",
                        f"{int(me_row['over_1h_count']):,}회 ({me_row['over_1h_pct']:.1f}%)",
                    )

                if not me_events.empty and me_events["prev_user"].nunique() >= 1:
                    by_partner = (
                        me_events.groupby("prev_user", as_index=False)
                        .agg(
                            cnt=("diff_sec", "count"),
                            avg_s=("diff_sec", "mean"),
                        )
                        .sort_values("avg_s", ascending=True)
                    )
                    partner_parts = [
                        f"**{html.escape(str(r['prev_user']))}** 메시지 후 평균 `{format_duration_ko(r['avg_s'])}` ({int(r['cnt']):,}회)"
                        for _, r in by_partner.iterrows()
                    ]
                    st.caption("상대방별 내 평균 답장 속도: " + " · ".join(partner_parts))

            rs_left, rs_right = st.columns(2)

            with rs_left:
                speed_df = user_reply_stats.sort_values("avg_sec", ascending=True).copy()
                fig_speed = px.bar(
                    speed_df,
                    x="User_clean",
                    y="avg_min",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="avg_label",
                    custom_data=["avg_label", "median_label", "reply_count"],
                    title="⏱️ 참여자별 평균 답장 시간 비교 (낮을수록 빠름)",
                )
                fig_speed.update_traces(
                    hovertemplate=(
                        "<b>%{x}</b><br>"
                        "평균 답장 시간: %{customdata[0]}<br>"
                        "중앙값 답장 시간: %{customdata[1]}<br>"
                        "유효 답장 횟수: %{customdata[2]:,}회"
                        "<extra></extra>"
                    )
                )
                fig_speed = style_bar_figure(
                    fig_speed,
                    y_max=float(speed_df["avg_min"].max()),
                    y_title="평균 답장 시간 (분)",
                )
                st.plotly_chart(fig_speed, width="stretch", key="chart_reply_speed")

            with rs_right:
                ignore_df = user_reply_stats.sort_values(
                    "over_1h_count", ascending=False
                ).copy()
                ignore_df["ignore_label"] = ignore_df.apply(
                    lambda r: f"{int(r['over_1h_count']):,}회 ({r['over_1h_pct']:.1f}%)",
                    axis=1,
                )
                fig_ignore = px.bar(
                    ignore_df,
                    x="User_clean",
                    y="over_1h_count",
                    color="User_clean",
                    color_discrete_map=color_map,
                    text="ignore_label",
                    custom_data=["over_1h_pct", "reply_count"],
                    title="🙈 1시간 이상 읽고 답장하지 않은 횟수 (읽씹 카운트)",
                )
                fig_ignore.update_traces(
                    hovertemplate=(
                        "<b>%{x}</b><br>"
                        "1시간~6시간 지연 답장(읽씹): %{y:,}회<br>"
                        "본인 답장 중 비율: %{customdata[0]:.1f}% (총 %{customdata[1]:,}회)"
                        "<extra></extra>"
                    )
                )
                fig_ignore = style_bar_figure(
                    fig_ignore,
                    y_max=float(ignore_df["over_1h_count"].max()),
                    y_title="횟수 (회)",
                )
                st.plotly_chart(fig_ignore, width="stretch", key="chart_reply_ignore")

            reply_summary_table = pd.DataFrame(
                {
                    "참여자": user_reply_stats["User_clean"],
                    "평균 답장 시간": user_reply_stats["avg_label"],
                    "중앙값 답장 시간": user_reply_stats["median_label"],
                    "유효 답장 횟수": user_reply_stats["reply_count"],
                    "1시간 이상 지연(읽씹) 횟수": user_reply_stats["over_1h_count"],
                    "읽씹 비율(%)": user_reply_stats["over_1h_pct"],
                }
            )
            st.dataframe(
                reply_summary_table,
                hide_index=True,
                width="stretch",
                column_config={
                    "유효 답장 횟수": st.column_config.NumberColumn(format="%d회"),
                    "1시간 이상 지연(읽씹) 횟수": st.column_config.NumberColumn(format="%d회"),
                    "읽씹 비율(%)": st.column_config.ProgressColumn(
                        format="%.1f%%",
                        min_value=0,
                        max_value=max(
                            20.0, float(user_reply_stats["over_1h_pct"].max()) * 1.2
                        ),
                    ),
                },
            )

            st.divider()
            st.markdown("#### 🚀 가장 빠른 답장 TOP 5")
            exclude_zero_sec = st.checkbox(
                "0초(같은 초 내 동시 전송) 제외하고 1초 이상 답장만 보기",
                value=True,
                help="카카오톡 CSV는 초 단위까지만 기록되므로 같은 초(0초)에 동시에 보낸 메시지를 제외하면 실제 보고 답장한 1초 이상 기록을 볼 수 있습니다.",
            )

            candidate_fast = (
                reply_events[reply_events["diff_sec"] > 0]
                if exclude_zero_sec
                else reply_events
            )
            if candidate_fast.empty:
                candidate_fast = reply_events

            fastest_top5 = (
                candidate_fast.sort_values(["diff_sec", "dt"], ascending=[True, True])
                .head(5)
                .reset_index(drop=True)
            )

            top5_display = pd.DataFrame(
                {
                    "순위": [f"{i}위" for i in range(1, len(fastest_top5) + 1)],
                    "답장 소요 시간": fastest_top5["diff_sec"].map(
                        lambda s: "0초 (1초 미만)" if s == 0 else format_duration_ko(s)
                    ),
                    "답장한 사람": fastest_top5["User_clean"],
                    "답장 내용": fastest_top5["Message_str"],
                    "이전 발신자": fastest_top5["prev_user"],
                    "이전 메시지": fastest_top5["prev_msg"],
                    "답장 시각": fastest_top5["Date"].astype(str),
                }
            )
            st.dataframe(top5_display, hide_index=True, width="stretch")
        else:
            st.warning("조건을 만족하는 답장 기록을 계산할 수 없습니다.")
else:
    st.info("👈 왼쪽 사이드바에서 분석할 카카오톡 대화 CSV 파일을 업로드해 주세요.")
