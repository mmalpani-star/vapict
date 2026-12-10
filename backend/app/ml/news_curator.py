"""NewsCurator – one tailored cautionary vaping-health article per day.

Corpus = curated offline set of real peer-reviewed studies / public-health
reports (always available) + optional live RSS items (Google News health
query) when the network is reachable. The user's telemetry is turned into a
*habit profile* document; TF-IDF cosine similarity picks the single article
most relevant to that user's specific pattern.
"""
from __future__ import annotations

import hashlib
import logging
import os
import re
from datetime import date, datetime
from urllib.parse import quote_plus

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
from sqlalchemy.orm import Session

from app.database import NewsArticle

log = logging.getLogger("vapict.news")


def _pubmed(title: str) -> str:
    return f"https://pubmed.ncbi.nlm.nih.gov/?term={quote_plus(title)}"


# Real, verifiable sources. Links resolve via PubMed search on the exact title.
CURATED_ARTICLES: list[dict] = [
    {
        "title": "Hidden Formaldehyde in E-Cigarette Aerosols",
        "source": "New England Journal of Medicine",
        "published": "2015-01",
        "summary": "Running an e-cigarette at high voltage produced formaldehyde-releasing agents in the aerosol; none were detected at low voltage. Hotter coils turn more liquid into carbonyl toxicants.",
        "tags": "high wattage voltage coil temperature formaldehyde carbonyl cancer heat",
    },
    {
        "title": "Metal Concentrations in e-Cigarette Liquid and Aerosol Samples: The Contribution of Metallic Coils",
        "source": "Environmental Health Perspectives",
        "published": "2018-02",
        "summary": "Aerosol from users' own devices contained lead, chromium, nickel and manganese at higher levels than the refill liquid, which points to the heating coil as the source of the metals.",
        "tags": "coil metal wattage heating lead nickel chromium aerosol inhaled",
    },
    {
        "title": "Flavoring Chemicals in E-Cigarettes: Diacetyl, 2,3-Pentanedione, and Acetoin in a Sample of 51 Products",
        "source": "Environmental Health Perspectives",
        "published": "2016-06",
        "summary": "Diacetyl, a flavoring linked to bronchiolitis obliterans ('popcorn lung') in exposed workers, was found in 39 of 51 flavored e-liquids tested.",
        "tags": "flavor diacetyl popcorn lung bronchiolitis airway scarring",
    },
    {
        "title": "Association of E-Cigarette Use With Respiratory Disease Among Adults: A Longitudinal Analysis",
        "source": "American Journal of Preventive Medicine",
        "published": "2020-02",
        "summary": "In the national PATH cohort, adults who vaped had higher odds of later developing respiratory disease (COPD, chronic bronchitis, emphysema or asthma), independent of cigarette smoking.",
        "tags": "respiratory disease COPD asthma bronchitis emphysema heavy daily use longitudinal lung function",
    },
    {
        "title": "Electronic Cigarette Use and Respiratory Symptoms in Adolescents",
        "source": "American Journal of Respiratory and Critical Care Medicine",
        "published": "2017-04",
        "summary": "Vaping was associated with about twice the risk of chronic bronchitic symptoms (cough, phlegm), and the risk rose with how often people vaped.",
        "tags": "bronchitis cough phlegm frequency heavy daily puffs respiratory symptoms",
    },
    {
        "title": "E-Cigarette Use Causes a Unique Innate Immune Response in the Lung, Involving Increased Neutrophilic Activation and Altered Mucin Secretion",
        "source": "American Journal of Respiratory and Critical Care Medicine",
        "published": "2018-02",
        "summary": "Vapers' airway secretions showed raised neutrophil-activation proteins and the mucin MUC5AC, markers of airway inflammation and mucus overproduction seen in chronic lung disease.",
        "tags": "airway inflammation mucus deep inhalation long draws immune neutrophil lung",
    },
    {
        "title": "Fourth generation e-cigarette vaping induces transient lung inflammation and gas exchange disturbances: results from two randomized clinical trials",
        "source": "American Journal of Physiology – Lung Cellular and Molecular Physiology",
        "published": "2019-05",
        "summary": "Short, high-power vaping sessions caused transient gas-exchange disturbances and a rise in a blood marker of lung epithelial injury, even with nicotine-free liquid.",
        "tags": "high power wattage gas exchange oxygen lung inflammation acute session binge burst",
    },
    {
        "title": "Effects of nicotine on sleep during consumption, withdrawal and replacement therapy",
        "source": "Sleep Medicine Reviews",
        "published": "2009-10",
        "summary": "Nicotine is a stimulant: use is linked to taking longer to fall asleep, shorter total sleep and disrupted REM and deep sleep. Withdrawal during the night also fragments sleep.",
        "tags": "sleep REM night late night bedtime insomnia nicotine stimulant midnight",
    },
    {
        "title": "Nicotine delivery and cigarette equivalents from vaping a JUUL pod",
        "source": "Tobacco Control",
        "published": "2022-03",
        "summary": "High-concentration (~5%) nicotine-salt pods delivered nicotine at levels comparable to combustible cigarettes, which raises the risk of dependence for people who use them heavily.",
        "tags": "nicotine salt 5% high concentration dependence addiction pod delivery",
    },
    {
        "title": "E-Cigarette Use Among Youth and Young Adults: A Report of the Surgeon General",
        "source": "U.S. Department of Health and Human Services",
        "published": "2016-12",
        "summary": "Nicotine exposure while the brain is still developing (to about age 25) can harm attention, learning and impulse control, and can prime the brain for addiction to other substances.",
        "tags": "nicotine brain development addiction attention young adult dependence craving",
    },
    {
        "title": "Update: Characteristics of a Nationwide Outbreak of E-cigarette, or Vaping, Product Use-Associated Lung Injury",
        "source": "CDC Morbidity and Mortality Weekly Report",
        "published": "2020-01",
        "summary": "The 2019–2020 EVALI outbreak hospitalized more than 2,600 people in the U.S. and killed dozens. Vitamin E acetate in illicit THC cartridges was strongly linked to the cases.",
        "tags": "EVALI lung injury hospitalization vitamin E acetate THC illicit cartridge",
    },
    {
        "title": "Public Health Consequences of E-Cigarettes",
        "source": "National Academies of Sciences, Engineering, and Medicine",
        "published": "2018-01",
        "summary": "A national evidence review found that e-cigarettes contain and emit potentially toxic substances, and found substantial evidence that vaping produces symptoms of nicotine dependence.",
        "tags": "dependence toxic substances evidence review craving compulsive nicotine",
    },
    {
        "title": "E-cigarette use and respiratory disorders: an integrative review of converging evidence from epidemiological and laboratory studies",
        "source": "European Respiratory Journal",
        "published": "2021-01",
        "summary": "Epidemiological and lab studies agree: vaping is consistently associated with asthma, COPD and respiratory symptoms, and lab work shows plausible mechanisms of airway damage.",
        "tags": "asthma COPD respiratory review airway damage lung heavy use",
    },
    {
        "title": "Chronic E-Cigarette Use Impairs Endothelial Function on the Physiological and Cellular Levels",
        "source": "Arteriosclerosis, Thrombosis, and Vascular Biology",
        "published": "2022-11",
        "summary": "Chronic vapers showed impaired blood-vessel function (flow-mediated dilation) comparable to that seen in cigarette smokers, an early marker of cardiovascular disease.",
        "tags": "heart vascular endothelial cardiovascular chronic long tenure years",
    },
]
for _a in CURATED_ARTICLES:
    _a["url"] = _pubmed(_a["title"])


# --------------------------------------------------------------------------- #
# Live RSS (optional, best-effort)
# --------------------------------------------------------------------------- #
RSS_FEEDS = [
    "https://news.google.com/rss/search?q=vaping+lung+health+study&hl=en-US&gl=US&ceid=US:en",
    "https://news.google.com/rss/search?q=e-cigarette+FDA+warning&hl=en-US&gl=US&ceid=US:en",
]
CAUTION_TERMS = re.compile(
    r"\b(risk|harm|warn|warning|lung|injur|toxic|disease|damage|danger|study|linked|asthma|"
    r"addict|cancer|heart|recall|seiz|ban|illegal|EVALI|metal|inflamm)",
    re.I,
)
VAPING_TERMS = re.compile(r"\b(vap|e-cig|ecig|e-cigarette|nicotine|juul|disposable)", re.I)


def fetch_rss(timeout: float = 4.0, max_items: int = 25) -> list[dict]:
    if os.environ.get("VAPICT_OFFLINE") == "1":
        return []
    try:
        import feedparser
        import httpx
    except ImportError:  # pragma: no cover
        return []
    items: list[dict] = []
    for url in RSS_FEEDS:
        try:
            resp = httpx.get(url, timeout=timeout, follow_redirects=True, headers={"User-Agent": "vapict-news/1.0"})
            feed = feedparser.parse(resp.content)
        except Exception as exc:  # network down, DNS, etc.
            log.info("RSS fetch failed for %s: %s", url, exc)
            continue
        for e in feed.entries[:max_items]:
            title = re.sub(r"\s+-\s+[^-]+$", "", e.get("title", "")).strip()
            summary = re.sub("<[^>]+>", " ", e.get("summary", "")).strip()
            text = f"{title} {summary}"
            if not title or not (CAUTION_TERMS.search(text) and VAPING_TERMS.search(text)):
                continue
            src = e.get("source", {}).get("title") if isinstance(e.get("source"), dict) else None
            pub = e.get("published_parsed")
            items.append(
                {
                    "title": title[:290],
                    "source": src or "News",
                    "url": e.get("link", ""),
                    "published": datetime(*pub[:6]).strftime("%Y-%m-%d") if pub else date.today().isoformat(),
                    "summary": (summary or title)[:600],
                    "tags": "news",
                }
            )
    return items


def refresh_live_news(session: Session) -> int:
    added = 0
    existing = {t for (t,) in session.query(NewsArticle.title).all()}
    for item in fetch_rss():
        if item["title"] in existing:
            continue
        session.add(NewsArticle(**item, origin="rss"))
        existing.add(item["title"])
        added += 1
    session.commit()
    return added


# --------------------------------------------------------------------------- #
# Habit profile -> article matching
# --------------------------------------------------------------------------- #
HABIT_SIGNALS = {
    "late_night": ("vaping late at night", "sleep REM night late night bedtime insomnia midnight nicotine stimulant"),
    "long_draws": ("long, deep puffs", "deep inhalation long draws airway inflammation mucus lung neutrophil"),
    "high_wattage": ("high power setting", "high wattage voltage power coil temperature heat formaldehyde carbonyl metal"),
    "high_nicotine": ("strong nicotine", "nicotine salt 5% high concentration dependence addiction pod delivery"),
    "heavy_use": ("lots of puffs a day", "heavy daily use frequency respiratory disease bronchitis COPD asthma cough"),
    "binge": ("many puffs in a row", "binge burst acute session craving compulsive dependence high power"),
    "long_tenure": ("years of vaping", "chronic long tenure years cardiovascular heart vascular"),
}


def habit_signals(f: dict) -> list[tuple[str, float]]:
    """Map telemetry features -> weighted habit signals (strongest first)."""
    s: list[tuple[str, float]] = []
    if f.get("late_night_share", 0) > 0.12:
        s.append(("late_night", min(3.0, f["late_night_share"] / 0.12)))
    if f.get("avg_puff_duration_ms", 0) > 3000 or f.get("long_draw_share", 0) > 0.3:
        s.append(("long_draws", 1.0 + 2 * f.get("long_draw_share", 0)))
    if f.get("coil_wattage", 0) >= 20:
        s.append(("high_wattage", min(3.0, f["coil_wattage"] / 20)))
    if f.get("nicotine_strength_pct", 0) >= 3:
        s.append(("high_nicotine", f["nicotine_strength_pct"] / 3))
    if f.get("daily_puffs", 0) > 150:
        s.append(("heavy_use", min(3.0, f["daily_puffs"] / 150)))
    if f.get("binge_sessions_24h", 0) >= 1:
        s.append(("binge", 1.0 + f["binge_sessions_24h"]))
    if f.get("tenure_days", 0) > 730:
        s.append(("long_tenure", 0.8))
    return sorted(s, key=lambda x: -x[1])


class NewsCurator:
    def __init__(self, session: Session):
        self.articles = session.query(NewsArticle).all()
        docs = [f"{a.title} {a.summary} {a.tags} {a.tags}" for a in self.articles]
        self.vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2), sublinear_tf=True)
        self.matrix = self.vectorizer.fit_transform(docs) if docs else None

    def _scores(self, signals: list[tuple[str, float]], today: date) -> np.ndarray:
        query = " ".join(" ".join([HABIT_SIGNALS[k][1]] * max(1, round(w * 2))) for k, w in signals)
        scores = cosine_similarity(self.vectorizer.transform([query]), self.matrix).ravel()
        # Small freshness boost for live news from the last week.
        for i, a in enumerate(self.articles):
            if a.origin == "rss":
                try:
                    age = (today - date.fromisoformat(a.published[:10])).days
                    scores[i] += 0.05 if age <= 7 else 0.0
                except ValueError:
                    pass
        return scores

    def _primary_signal(self, signals: list[tuple[str, float]], idx: int) -> str:
        """The habit signal this article actually matches best."""
        sig_vecs = self.vectorizer.transform([HABIT_SIGNALS[k][1] for k, _ in signals])
        sig_sims = cosine_similarity(sig_vecs, self.matrix[idx]).ravel() * np.array([w for _, w in signals])
        return signals[int(np.argmax(sig_sims))][0]

    def _card(self, idx: int, score: float, signals, today: date) -> dict:
        a = self.articles[idx]
        primary = self._primary_signal(signals, idx)
        return {
            "title": a.title,
            "source": a.source,
            "published": a.published,
            "url": a.url,
            "summary": a.summary,
            "origin": a.origin,
            "score": round(float(score), 3),
            "matched_signals": [HABIT_SIGNALS[k][0] for k, _ in signals[:3]],
            "primary_signal": HABIT_SIGNALS[primary][0],
            "reason": f"Picked because of {HABIT_SIGNALS[primary][0]}",
            "date": today.isoformat(),
        }

    def _pick_index(self, scores: np.ndarray, today: date) -> int:
        # One article per day: rotate deterministically among near-ties by date.
        top = float(scores.max())
        candidates = [i for i in np.argsort(-scores) if scores[i] >= top - 0.03]
        day_hash = int(hashlib.sha1(today.isoformat().encode()).hexdigest(), 16)
        return int(candidates[day_hash % len(candidates)])

    def pick(self, features: dict, today: date) -> dict | None:
        if not self.articles:
            return None
        signals = habit_signals(features) or [("heavy_use", 1.0)]
        scores = self._scores(signals, today)
        idx = self._pick_index(scores, today)
        return self._card(idx, scores[idx], signals, today)

    def feed(self, features: dict, today: date) -> dict:
        """Today's pick + the whole library ranked by relevance to this user's habits."""
        signals = habit_signals(features) or [("heavy_use", 1.0)]
        if not self.articles:
            return {"today": None, "articles": [], "signals": []}
        scores = self._scores(signals, today)
        pick_idx = self._pick_index(scores, today)
        top = float(scores.max()) or 1.0
        ranked = []
        for i in np.argsort(-scores):
            card = self._card(int(i), scores[i], signals, today)
            card["relevance"] = round(float(scores[i]) / top, 3)
            card["is_today"] = int(i) == pick_idx
            ranked.append(card)
        total_w = sum(w for _, w in signals)
        return {
            "today": self._card(pick_idx, scores[pick_idx], signals, today),
            "articles": ranked,
            "signals": [{"key": k, "label": HABIT_SIGNALS[k][0], "weight": round(w / total_w, 3)} for k, w in signals],
            "date": today.isoformat(),
        }
