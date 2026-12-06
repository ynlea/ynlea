import fs from 'node:fs'
import path from 'node:path'

const USERNAME = process.env.GITHUB_USERNAME || 'ynlea'
const TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || ''
const OUT_DIR = process.env.OUT_DIR || path.resolve(process.cwd(), 'dist')

if (!TOKEN) {
  console.error('GITHUB_TOKEN is required to query GitHub GraphQL API.')
  process.exit(1)
}

const QUERY = `
query($login: String!) {
  user(login: $login) {
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
      totalCount
      nodes {
        name
        stargazerCount
        forkCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
          }
        }
      }
    }
  }
}
`

async function fetchStats() {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'ynlea-profile-stats'
    },
    body: JSON.stringify({ query: QUERY, variables: { login: USERNAME } })
  })
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status}: ${await res.text()}`)
  }
  const json = await res.json()
  if (json.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`)
  }
  return json.data.user
}

function computeStreaks(weeks) {
  const days = weeks.flatMap(w => w.contributionDays)
  let longest = 0
  let run = 0
  for (const d of days) {
    if (d.contributionCount > 0) {
      run++
      if (run > longest) longest = run
    } else {
      run = 0
    }
  }
  // Current streak (allowing today=0 if yesterday > 0)
  let current = 0
  let idx = days.length - 1
  if (idx >= 0 && days[idx].contributionCount === 0) idx--
  while (idx >= 0 && days[idx].contributionCount > 0) {
    current++
    idx--
  }
  const activeDays = days.filter(d => d.contributionCount > 0).length
  return { current, longest, activeDays }
}

function aggregateLanguages(nodes) {
  const map = new Map()
  let total = 0
  for (const repo of nodes) {
    if (repo.name.toLowerCase() === USERNAME.toLowerCase()) continue
    for (const edge of repo.languages.edges) {
      const name = edge.node.name
      const color = edge.node.color || '#64748b'
      const cur = map.get(name) || { name, color, size: 0 }
      cur.size += edge.size
      map.set(name, cur)
      total += edge.size
    }
  }
  const sorted = [...map.values()].sort((a, b) => b.size - a.size)
  const top = sorted.slice(0, 5)
  const restSize = sorted.slice(5).reduce((acc, x) => acc + x.size, 0)
  if (restSize > 0) {
    top.push({ name: 'Other', color: '#94a3b8', size: restSize })
  }
  return top.map(item => ({
    ...item,
    pct: total > 0 ? (item.size / total) * 100 : 0
  }))
}

function esc(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function renderCard(stats, mode) {
  const isDark = mode === 'dark'
  const t = isDark
    ? {
        bg: '#0d1117',
        panel: '#161b22',
        border: '#30363d',
        divider: '#21262d',
        title: '#f0f6fc',
        muted: '#8b949e',
        accentA: '#f472b6',
        accentB: '#a78bfa',
        accentC: '#38bdf8',
        barBg: '#21262d',
        pillBg: '#21262d'
      }
    : {
        bg: '#ffffff',
        panel: '#f8fafc',
        border: '#d8dee4',
        divider: '#e2e8f0',
        title: '#0f172a',
        muted: '#57606a',
        accentA: '#db2777',
        accentB: '#7c3aed',
        accentC: '#0284c7',
        barBg: '#e2e8f0',
        pillBg: '#f1f5f9'
      }

  const W = 920
  const H = 206
  const barX = 486
  const barY = 72
  const barW = 392
  const barH = 12

  // Segmented language bar rects
  let curX = barX
  const segments = stats.languages.map((lang, idx) => {
    const segW = idx === stats.languages.length - 1
      ? Math.max(0, barX + barW - curX)
      : Math.max(2, Math.round((lang.pct / 100) * barW))
    const rect = `<rect x="${curX}" y="${barY}" width="${segW}" height="${barH}" fill="${esc(lang.color)}"/>`
    curX += segW
    return rect
  }).join('\n      ')

  // Language legend (2 columns x 3 rows)
  const legendItems = stats.languages.map((lang, i) => {
    const col = i % 2
    const row = Math.floor(i / 2)
    const lx = barX + col * 204
    const ly = 114 + row * 28
    return `<g transform="translate(${lx}, ${ly})">
      <circle cx="5" cy="-4.5" r="4.5" fill="${esc(lang.color)}"/>
      <text x="16" y="0" font-family="'SF Pro Text', 'Inter', -apple-system, sans-serif" font-size="13" font-weight="600" fill="${t.title}">${esc(lang.name)}</text>
      <text x="180" y="0" text-anchor="end" font-family="'SF Mono', ui-monospace, monospace" font-size="12.5" fill="${t.muted}">${lang.pct.toFixed(1)}%</text>
    </g>`
  }).join('\n    ')

  const updated = new Date().toISOString().slice(0, 10)

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="GitHub Activity and Top Languages for @${esc(USERNAME)}">
  <defs>
    <clipPath id="barClip-${mode}">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6"/>
    </clipPath>
    <linearGradient id="topGrad-${mode}" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${t.accentA}"/>
      <stop offset="50%" stop-color="${t.accentB}"/>
      <stop offset="100%" stop-color="${t.accentC}"/>
    </linearGradient>
  </defs>

  <!-- Main Card -->
  <rect x="0.75" y="0.75" width="${W - 1.5}" height="${H - 1.5}" rx="16" fill="${t.bg}" stroke="${t.border}" stroke-width="1.5"/>

  <!-- Left Panel: Activity -->
  <g transform="translate(32, 30)">
    <text x="0" y="14" font-family="'SF Pro Display', 'Inter', -apple-system, sans-serif" font-size="15" font-weight="700" fill="${t.title}">GitHub Activity</text>
    <text x="394" y="14" text-anchor="end" font-family="'SF Mono', ui-monospace, monospace" font-size="11.5" fill="${t.muted}">past 12 months · ${updated}</text>

    <!-- 2x2 Metric Tiles -->
    <g transform="translate(0, 32)">
      <!-- Tile 1: Total Contributions -->
      <rect x="0" y="0" width="190" height="58" rx="10" fill="${t.panel}" stroke="${t.divider}" stroke-width="1"/>
      <text x="14" y="22" font-family="'SF Pro Text', 'Inter', sans-serif" font-size="11.5" font-weight="500" fill="${t.muted}">Total Contributions</text>
      <text x="14" y="46" font-family="'SF Mono', ui-monospace, monospace" font-size="22" font-weight="700" fill="${t.accentA}">${stats.totalContributions.toLocaleString('en-US')}</text>

      <!-- Tile 2: Commits -->
      <rect x="204" y="0" width="190" height="58" rx="10" fill="${t.panel}" stroke="${t.divider}" stroke-width="1"/>
      <text x="218" y="22" font-family="'SF Pro Text', 'Inter', sans-serif" font-size="11.5" font-weight="500" fill="${t.muted}">Commits</text>
      <text x="218" y="46" font-family="'SF Mono', ui-monospace, monospace" font-size="22" font-weight="700" fill="${t.accentB}">${stats.totalCommits.toLocaleString('en-US')}</text>

      <!-- Tile 3: Active Days / Longest Streak -->
      <rect x="0" y="70" width="190" height="58" rx="10" fill="${t.panel}" stroke="${t.divider}" stroke-width="1"/>
      <text x="14" y="92" font-family="'SF Pro Text', 'Inter', sans-serif" font-size="11.5" font-weight="500" fill="${t.muted}">Longest Streak</text>
      <text x="14" y="116" font-family="'SF Mono', ui-monospace, monospace" font-size="22" font-weight="700" fill="${t.accentC}">${stats.longestStreak}d</text>
      <text x="176" y="114" text-anchor="end" font-family="'SF Mono', ui-monospace, monospace" font-size="11.5" fill="${t.muted}">${stats.activeDays} active days</text>

      <!-- Tile 4: Public Repos & Stars -->
      <rect x="204" y="70" width="190" height="58" rx="10" fill="${t.panel}" stroke="${t.divider}" stroke-width="1"/>
      <text x="218" y="92" font-family="'SF Pro Text', 'Inter', sans-serif" font-size="11.5" font-weight="500" fill="${t.muted}">Public Repos</text>
      <text x="218" y="116" font-family="'SF Mono', ui-monospace, monospace" font-size="22" font-weight="700" fill="${t.title}">${stats.publicRepos}</text>
      <text x="380" y="114" text-anchor="end" font-family="'SF Mono', ui-monospace, monospace" font-size="11.5" fill="${t.muted}">★ ${stats.totalStars}</text>
    </g>
  </g>

  <!-- Vertical divider -->
  <line x1="456" y1="26" x2="456" y2="${H - 26}" stroke="${t.divider}" stroke-width="1.2"/>

  <!-- Right Panel: Top Languages -->
  <text x="${barX}" y="44" font-family="'SF Pro Display', 'Inter', -apple-system, sans-serif" font-size="15" font-weight="700" fill="${t.title}">Top Languages</text>
  <text x="${barX + barW}" y="44" text-anchor="end" font-family="'SF Mono', ui-monospace, monospace" font-size="11.5" fill="${t.muted}">public repositories</text>

  <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="${t.barBg}"/>
  <g clip-path="url(#barClip-${mode})">
      ${segments}
  </g>

  ${legendItems}
</svg>
`
}

const user = await fetchStats()
const streaks = computeStreaks(user.contributionsCollection.contributionCalendar.weeks)
const publicNodes = user.repositories.nodes
const stats = {
  totalContributions: user.contributionsCollection.contributionCalendar.totalContributions,
  totalCommits: user.contributionsCollection.totalCommitContributions,
  longestStreak: streaks.longest,
  currentStreak: streaks.current,
  activeDays: streaks.activeDays,
  publicRepos: publicNodes.filter(r => r.name.toLowerCase() !== USERNAME.toLowerCase()).length,
  totalStars: publicNodes.reduce((acc, r) => acc + r.stargazerCount, 0),
  languages: aggregateLanguages(publicNodes)
}

fs.mkdirSync(OUT_DIR, { recursive: true })
fs.writeFileSync(path.join(OUT_DIR, 'stats-light.svg'), renderCard(stats, 'light'))
fs.writeFileSync(path.join(OUT_DIR, 'stats-dark.svg'), renderCard(stats, 'dark'))
console.log('Generated stats-light.svg and stats-dark.svg:', JSON.stringify(stats))
