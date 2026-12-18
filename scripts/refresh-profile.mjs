import { writeFile } from 'node:fs/promises';

const login = 'Srujann31';
const token = process.env.GH_TOKEN;
if (!token) throw new Error('GH_TOKEN is required to read the GitHub contribution calendar.');

const assets = new URL('../assets/', import.meta.url);
const colors = ['#488bce', '#398d89', '#a67cde', '#ce7b49', '#7d91af', '#8b9ab0'];
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[character]);

async function request(path, query) {
  const response = await fetch('https://api.github.com' + path, {
    headers: {
      Authorization: 'Bearer ' + token,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': login + '-profile-assets',
    },
    ...(query && { method: 'POST', body: JSON.stringify(query) }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status + ' for ' + path);
  return { data: await response.json(), more: (response.headers.get('link') ?? '').includes('rel="next"') };
}

function frame(title, width, height, body, extraStyles = '') {
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-labelledby="title">\n' +
    '<title id="title">' + escape(title) + '</title>\n<style>\n' +
    'text{font-family:system-ui,Segoe UI,sans-serif;fill:#18334c}.panel{fill:#f6f9fd;stroke:#d4e2f0}' +
    '.muted{fill:#4b627b}.accent{fill:#255d96}.track{fill:#e0eaf4}' +
    '.level0{fill:#dfe9f4}.level1{fill:#b0d9d3}.level2{fill:#69b8ad}.level3{fill:#348d84}.level4{fill:#216a62}' +
    '@media(prefers-color-scheme:dark){text{fill:#e1ebf9}.panel{fill:#111e2e;stroke:#324960}' +
    '.muted{fill:#a8bdd3}.accent{fill:#9acbff}.track{fill:#263b53}' +
    '.level0{fill:#22354b}.level1{fill:#235952}.level2{fill:#287567}.level3{fill:#3fa28b}.level4{fill:#76d6b6}}' +
    extraStyles + '\n</style>\n' +
    '<rect class="panel" x=".5" y=".5" width="' + (width-1) + '" height="' + (height-1) +
    '" rx="14"/>\n' + body + '\n</svg>\n';
}

async function sources() {
  const query = {
    query: 'query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date weekday contributionCount contributionLevel}}}}}}',
    variables: { login },
  };
  const [user, graph] = await Promise.all([request('/users/' + login), request('/graphql', query)]);
  const calendar = graph.data.data?.user?.contributionsCollection?.contributionCalendar;
  if (!calendar?.weeks?.length) throw new Error('GitHub returned no contribution calendar.');
  const repos = [];
  for (let page = 1; ; page++) {
    const result = await request('/users/' + login + '/repos?type=owner&per_page=100&page=' + page);
    repos.push(...result.data.filter(repo => !repo.private && repo.owner.login.toLowerCase() === login.toLowerCase()));
    if (!result.more) break;
  }
  const languages = new Map();
  const originals = repos.filter(repo => !repo.fork);
  for (let i = 0; i < originals.length; i += 6) {
    const batch = await Promise.all(originals.slice(i, i + 6).map(repo => request('/repos/' + login +
      '/' + encodeURIComponent(repo.name) + '/languages')));
    for (const { data } of batch) {
      for (const [language, bytes] of Object.entries(data)) languages.set(language, (languages.get(language) ?? 0) + bytes);
    }
  }
  return { user: user.data, calendar, languages,
    stars: repos.reduce((count, repo) => count + repo.stargazers_count, 0) };
}

function statsCard({user, stars, calendar}) {
  const items = [
    [user.public_repos, 'Public repositories'],
    [stars, 'Stars received'],
    [calendar.totalContributions, 'Contributions'],
  ];
  return frame(login + ' GitHub statistics: ' + items.map(([value, title]) => value + ' ' + title.toLowerCase()).join(', '),
    360, 178, '<text x="21" y="34" font-size="17" font-weight="700">GitHub statistics</text>' +
    '<text class="muted" x="21" y="56" font-size="12">@' + login + '</text>' +
    items.map(([value, label], index) => {
      const x = 21 + index * 112;
      return '<text class="accent" x="' + x + '" y="111" font-size="25" font-weight="700">' +
        value.toLocaleString('en-US') + '</text><text class="muted" x="' + x + '" y="134" font-size="11">' + label + '</text>';
    }).join('') + '<text class="muted" x="21" y="158" font-size="10">Contributions cover the last year.</text>');
}

function languageCard({languages}) {
  const sorted = [...languages].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0]));
  const total = sorted.reduce((sum, [,bytes]) => sum + bytes, 0);
  const shown = sorted.slice(0, 5);
  const other = sorted.slice(5).reduce((sum, [,bytes]) => sum + bytes, 0);
  if (other) shown.push(['Other', other]);
  let cursor = 21;
  const chart = shown.map(([, bytes], index) => {
    const width = 318 * bytes / total;
    const mark = '<rect x="' + cursor.toFixed(3) + '" width="' + width.toFixed(3) +
      '" y="51" height="9" fill="' + colors[index] + '"/>';
    cursor += width;
    return mark;
  }).join('');
  return frame(login + ' most-used languages: ' + shown.map(([language, bytes]) => language +
    ' ' + (100 * bytes / total).toFixed(1) + '%').join(', '), 360, 178,
    '<text x="21" y="34" font-size="17" font-weight="700">Most-used languages</text>' +
    '<defs><clipPath id="language-bar"><rect x="21" y="51" width="318" height="9" rx="4.5"/></clipPath></defs>' +
    '<rect class="track" x="21" y="51" width="318" height="9" rx="4.5"/>' +
    '<g clip-path="url(#language-bar)">' + chart + '</g>' +
    shown.map(([language, bytes], index) => {
      const x = index % 2 === 0 ? 21 : 186;
      const y = 86 + 22 * Math.floor(index / 2);
      return '<circle cx="' + (x + 4) + '" cy="' + (y - 4) + '" r="4" fill="' + colors[index] + '"/>' +
        '<text x="' + (x + 14) + '" y="' + y + '" font-size="11">' + escape(language) + '</text>' +
        '<text class="muted" x="' + (x + 148) + '" y="' + y + '" text-anchor="end" font-size="11">' +
        (100 * bytes / total).toFixed(1) + '%</text>';
    }).join('') + '<text class="muted" x="21" y="158" font-size="10">Code volume in public, non-fork repositories</text>');
}

function snakeCard({calendar}) {
  const spacing = 14;
  const duration = 32;
  const weeks = calendar.weeks;
  const width = 30 + weeks.length * spacing;
  const levels = ['NONE','FIRST_QUARTILE','SECOND_QUARTILE','THIRD_QUARTILE','FOURTH_QUARTILE'];
  const x = column => 16 + spacing * column;
  const y = weekday => 59 + spacing * weekday;
  const coordinates = weeks.flatMap((_, col) => Array.from({ length: 7 }, (_, row) =>
    [x(col), y(col % 2 ? 6 - row : row)]));
  const path = coordinates.map(([a,b], i) => (i === 0 ? 'M' : 'L') + a + ' ' + b).join(' ');
  const eat = [];
  let month = '';
  const graph = weeks.map(({contributionDays}, col) => {
    const date = contributionDays[0]?.date ?? '';
    const key = date.slice(0,7);
    let label = '';
    if (date && key !== month && (col === 0 || col > 2)) {
      const formatted = new Intl.DateTimeFormat('en', {month:'short', timeZone:'UTC'}).format(new Date(date));
      label = '<text class="muted" x="' + (x(col)-4) + '" y="45" font-size="10">' + formatted + '</text>';
      month = key;
    }
    return label + contributionDays.map(({weekday, contributionLevel, contributionCount, date:day}) => {
      const level = Math.max(0, levels.indexOf(contributionLevel));
      const step = 7 * col + (col % 2 ? 6 - weekday : weekday);
      let animation = '';
      if (level > 0) {
        const reached = 4 + 89 * step / (coordinates.length - 1);
        eat.push('@keyframes e' + step + '{0%,' + reached.toFixed(3) +
          '%{opacity:1}' + (reached + .35).toFixed(3) + '%,98%{opacity:.16}100%{opacity:1}}');
        animation = ' style="animation:e' + step + ' ' + duration + 's linear infinite"';
      }
      return '<rect x="' + (x(col)-5) + '" y="' + (y(weekday)-5) +
        '" width="10" height="10" rx="2.3" class="level' + level + ' cell"' + animation +
        '><title>' + day + ' · ' + contributionCount + ' contributions</title></rect>';
    }).join('');
  }).join('\n');
  const snake = Array.from({length:6}, (_, i) => {
    const delay = (5-i) * .045;
    return '<rect x="-5" y="-5" width="10" height="10" rx="3" fill="#538cf2" opacity="' +
      (0.42 + i*.114).toFixed(3) + '"><animateMotion dur="' + duration + 's" begin="' + delay +
      's" repeatCount="indefinite" calcMode="linear" keyTimes="0;0.04;0.93;1" keyPoints="0;0;1;1" path="' +
      path + '"/></rect>';
  }).join('');
  return frame(login + ' animated contribution graph over the last year', width, 160,
    '<text x="15" y="25" font-size="14" font-weight="700">Contribution Snake</text>\n' +
    graph + '\n<g class="snake" aria-hidden="true">' + snake + '</g>',
    '.snake{animation:snake-in-out ' + duration + 's linear infinite}' +
    '@keyframes snake-in-out{0%,2%,100%{opacity:0}4%,93%{opacity:1}97%{opacity:0}}' +
    '@media(prefers-reduced-motion:reduce){.cell{animation:none!important}.snake{display:none}}' + eat.join('\n'));
}

const data = await sources();
const svgs = {
  'github-stats.svg': statsCard(data),
  'languages.svg': languageCard(data),
  'contribution-snake.svg': snakeCard(data),
};
await Promise.all(Object.entries(svgs).map(([name, svg]) => writeFile(new URL(name, assets), svg, 'utf8')));
console.log('Generated three public profile assets for ' + login + '.');

