/**
 * Draws the GitHub stats in the README as SVG files in assets/, one per theme.
 * Runs daily in .github/workflows/stats.yml. No dependencies and no outside services, only GitHub's own API.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const THEMES = {
    dark: { text: '#e8e4dc', muted: '#8f8a80', line: '#4a453d', accent: '#e0b887', lit: '#e0b887', shade: '#b98a54', tones: ['#e0b887', '#b98a54', '#8f6a3f', '#f3dfc2', '#6b5a45', '#4a453d'] },
    light: { text: '#151412', muted: '#595650', line: '#d6d3cc', accent: '#8a4b14', lit: '#bf8141', shade: '#9c5d28', tones: ['#8a4b14', '#bf8141', '#d9ad7c', '#5e3410', '#a89a88', '#d6d3cc'] }
};
const SANS = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`;
const MONO = `'Cascadia Code', 'Fira Code', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace`;
const DAY = 86400000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ---------- Drawing ---------- */

const escape = value => String(value).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const text = (x, y, value, fill, { size = 12, weight = 400, font = MONO, anchor = 'start' } = {}) =>
    `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}">${escape(value)}</text>`;

/** The same number for the same place every time, so a day's update only redraws the sand that changed. */
function noise(a, b, c = 0) {
    let h = (Math.imul(a, 374761393) + Math.imul(b, 668265263) + Math.imul(c, 974634777)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

/** Grains as one path per colour, strength and group. The groups settle one after the other. */
function drawSand(grains, theme) {
    const layers = new Map();
    for (const { x, y, tone, level, group } of grains) {
        const key = `${group}|${tone}|${level}`;
        if (!layers.has(key)) layers.set(key, []);
        layers.get(key).push([Math.round(x), Math.round(y)]);
    }
    const groups = Array.from({ length: 6 }, () => '');
    for (const [key, list] of [...layers].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const [group, tone, level] = key.split('|');
        let [px, py, d] = [0, 0, ''];
        for (const [x, y] of list.sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
            d += `${d ? 'm' : 'M'}${x - px} ${y - py}h2`;
            [px, py] = [x + 2, y];
        }
        groups[group] += `<path stroke="${theme[tone]}" opacity="${[0.35, 0.65, 0.95][level]}" d="${d.replace(/ -/g, '-')}"/>`;
    }
    const drawn = groups.map((paths, i) => paths && `<g class="s" style="animation-delay:${(i * 0.12).toFixed(2)}s">${paths}</g>`);
    return `<g fill="none" stroke-width="2">${drawn.join('')}</g>`;
}

const SETTLE = `<style>.s{animation:settle 1.6s cubic-bezier(.16,1,.3,1) both}@keyframes settle{from{opacity:0;transform:translate(-36px,-10px)}}@media (prefers-reduced-motion:reduce){.s{animation:none}}</style>`;
const svg = (width, height, label, content) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escape(label)}">${content}</svg>\n`;

/** A heading with the site's line down its left side. */
const card = (theme, title, content) =>
    svg(400, 156, title, `<rect y="4" width="2" height="140" fill="${theme.line}"/>${text(16, 18, title, theme.text, { size: 14.5, weight: 600, font: SANS })}${content}`);

/* ---------- Pictures ---------- */

/** The last year as a dune: the more contributions in a week, the higher the sand. Square root, so quiet weeks still show. */
function dune(theme, { year, total }) {
    const [W, BASE, PEAK] = [840, 164, 118];
    const weeks = [];
    for (let i = 0; i < year.length; i += 7) weeks.push(year.slice(i, i + 7).reduce((sum, day) => sum + day.count, 0));
    const max = Math.max(...weeks, 1);
    const step = W / weeks.length;
    const heightAt = x => {
        let [sum, weight] = [0, 0];
        weeks.forEach((count, i) => {
            const k = Math.exp(-(((x / step - i - 0.5) / 0.62) ** 2));
            sum += k * Math.sqrt(count / max);
            weight += k;
        });
        return 5 + (sum / weight) * PEAK;
    };

    const grains = [];
    for (let x = 1; x < W - 2; x += 3) {
        const height = heightAt(x);
        const slope = heightAt(x + 4) - heightAt(x - 4);
        const group = Math.min(5, Math.floor((x / W) * 5 + noise(x, 1)));
        for (let depth = 0; depth < height; depth += 3) {
            if (noise(x, depth, 1) > Math.max(0.6, Math.exp(-depth / 90))) continue;
            // Lit where it rises, in shade where it falls away, like the logo
            const tone = slope + (noise(x, depth, 2) - 0.5) * 1.5 >= 0 ? 'lit' : 'shade';
            const strength = noise(x, depth, 3) + Math.exp(-depth / 14) * 0.5;
            grains.push({ x: x + noise(x, depth, 4) * 2, y: BASE - height + depth + noise(x, depth, 5) * 2, tone, level: strength > 0.8 ? 2 : strength > 0.35 ? 1 : 0, group });
        }
    }

    let months = '';
    year.forEach(({ date }, i) => {
        const x = (i / 7) * step;
        if (date.endsWith('-01') && x < W - 24) months += text(x.toFixed(0), 184, MONTHS[+date.slice(5, 7) - 1], theme.muted, { size: 12 });
    });
    const amount = total.toLocaleString('en');
    const title = `<text x="0" y="22" font-family="${SANS}" font-size="20" font-weight="600" fill="${theme.text}"><tspan fill="${theme.accent}">${amount}</tspan> contributions in the last year</text>`;
    return svg(W, 190, `${amount} contributions in the last year`, SETTLE + title + drawSand(grains, theme) + months);
}

function numbers(theme, data) {
    const tiles = [['Commits', data.commits], ['Best day', data.best], ['Active days', data.active], ['Repositories', data.repos], ['Issues', data.issues], ['Stars', data.stars]];
    return card(theme, 'In numbers', tiles.map(([label, value], i) => {
        const [x, y] = [16 + (i % 3) * 130, i < 3 ? 60 : 118];
        return text(x, y, value.toLocaleString('en'), i ? theme.text : theme.accent, { size: 26, weight: 700, font: SANS }) + text(x, y + 18, label, theme.muted);
    }).join(''));
}

function streaks(theme, { current, longest, week }) {
    const side = (x, value, label) => text(x, 84, value, theme.text, { size: 26, weight: 700, font: SANS, anchor: 'middle' }) + text(x, 106, label, theme.muted, { anchor: 'middle' });
    return card(theme, 'Streaks', `${side(76, week, 'Last 7 days')}<circle cx="206" cy="76" r="37" fill="none" stroke="${theme.line}" stroke-width="4"/>
<path d="M206 39A37 37 0 ${current / longest > 0.5 ? 1 : 0} 1 ${ring(current / longest)}" fill="none" stroke="${theme.accent}" stroke-width="4"/>
${text(206, 86, current, theme.accent, { size: 28, weight: 700, font: SANS, anchor: 'middle' })}${text(206, 136, 'Current, in days', theme.muted, { anchor: 'middle' })}${side(336, longest, 'Longest')}`);
}
/** Where a ring filled to this share ends. Never quite full, as an arc cannot end where it starts. */
function ring(share) {
    const angle = Math.min(share || 0, 0.9999) * 2 * Math.PI;
    return `${(206 + 37 * Math.sin(angle)).toFixed(2)} ${(76 - 37 * Math.cos(angle)).toFixed(2)}`;
}

function weekdays(theme, { year }) {
    const totals = WEEKDAYS.map(() => 0);
    for (const { date, count } of year) totals[(new Date(date).getUTCDay() + 6) % 7] += count;
    const max = Math.max(...totals, 1);
    const grains = [];
    let labels = '';
    totals.forEach((total, day) => {
        const [left, height] = [18 + day * 54, Math.max(2, (total / max) * 78)];
        for (let x = 0; x < 34; x += 3) for (let y = 0; y < height; y += 3) {
            if (noise(x + day * 50, y, 6) > 0.86) continue;
            const strength = noise(x + day * 50, y, 7);
            grains.push({ x: left + x + noise(x, y, day) * 1.5, y: 128 - y - noise(y, x, day) * 1.5, tone: x < 17 ? 'lit' : 'shade', level: strength > 0.45 ? 2 : 1, group: Math.min(5, day) });
        }
        labels += text(left + 17, 122 - height, total.toLocaleString('en'), total === max ? theme.accent : theme.muted, { size: 11, anchor: 'middle' }) + text(left + 17, 146, WEEKDAYS[day], theme.muted, { anchor: 'middle' });
    });
    return card(theme, 'By weekday', SETTLE + drawSand(grains, theme) + labels);
}

function languages(theme, { languages: bytes }) {
    const all = Object.values(bytes).reduce((sum, size) => sum + size, 0) || 1;
    const top = Object.entries(bytes).sort((a, b) => b[1] - a[1]).slice(0, 6);
    let [bar, x] = ['', 16];
    const list = top.map(([name, size], i) => {
        const [share, column, y] = [size / all, 16 + (i % 2) * 192, 80 + Math.floor(i / 2) * 27];
        const width = Math.max(2, share * 376);
        bar += `<rect x="${x.toFixed(1)}" y="36" width="${width.toFixed(1)}" height="12" fill="${theme.tones[i]}"/>`;
        x += width;
        return `<rect x="${column}" y="${y - 9}" width="10" height="10" fill="${theme.tones[i]}"/>${text(column + 18, y, name, theme.text, { size: 12.5 })}${text(column + 168, y, `${(share * 100).toFixed(1)}%`, theme.muted, { anchor: 'end' })}`;
    });
    return card(theme, 'Most used languages', bar + list.join(''));
}

/* ---------- Data ---------- */

/** Adds what is counted from the days. Expects every day in order, up to today. */
export function summarise({ days, ...rest }) {
    // GitHub's own year: from the Sunday a year back
    const last = days.length - 1;
    const start = Math.max(0, last - 364 - new Date(new Date(days[last].date) - 364 * DAY).getUTCDay());
    const year = days.slice(start);
    let [run, longest] = [0, 0];
    for (const { count } of days) longest = Math.max(longest, (run = count ? run + 1 : 0));
    // Today is not over, so an empty one does not break the streak
    let current = 0;
    for (let i = days[last].count ? last : last - 1; i >= 0 && days[i].count; i--) current++;
    const sum = list => list.reduce((total, day) => total + day.count, 0);
    return { ...rest, year, total: sum(year), week: sum(days.slice(-7)), best: Math.max(...days.map(day => day.count)), active: year.filter(day => day.count).length, current, longest };
}

export function render(data) {
    const files = {};
    for (const [name, theme] of Object.entries(THEMES)) {
        for (const [file, draw] of Object.entries({ dune, numbers, streaks, weekdays, languages })) files[`${file}-${name}.svg`] = draw(theme, data);
    }
    return files;
}

async function request(path, body) {
    const res = await fetch(`https://api.github.com/${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
        ...(body && { body: JSON.stringify(body) })
    });
    const json = await res.json();
    if (!res.ok || json.errors) throw new Error(`GitHub ${path}: ${res.status} ${JSON.stringify(json.errors ?? json.message)}`);
    return json;
}

async function load(login) {
    const query = async fields => (await request('graphql', { query: `query($login:String!){user(login:$login){${fields}}}`, variables: { login } })).data.user;
    const user = await query(`issues{totalCount} contributionsCollection{contributionYears}
        repositories(first:100,ownerAffiliations:OWNER,privacy:PUBLIC,isFork:false){totalCount nodes{stargazerCount languages(first:20){edges{size node{name}}}}}`);
    const { contributionYears: years } = user.contributionsCollection;
    const calendars = await query(years.map(y => `y${y}:contributionsCollection(from:"${y}-01-01T00:00:00Z",to:"${y}-12-31T23:59:59Z"){contributionCalendar{weeks{contributionDays{date contributionCount}}}}`).join(' '));
    const { total_count: commits } = await request(`search/commits?q=author:${login}&per_page=1`);

    const counts = new Map(Object.values(calendars).flatMap(c => c.contributionCalendar.weeks).flatMap(w => w.contributionDays).map(d => [d.date, d.contributionCount]));
    const days = [];
    for (let time = Date.UTC(Math.min(...years, new Date().getUTCFullYear() - 1), 0, 1); time <= Date.now(); time += DAY) {
        const date = new Date(time).toISOString().slice(0, 10);
        days.push({ date, count: counts.get(date) ?? 0 });
    }
    const languages = {};
    for (const { node, size } of user.repositories.nodes.flatMap(repo => repo.languages.edges)) languages[node.name] = (languages[node.name] ?? 0) + size;
    return { days, commits, languages, issues: user.issues.totalCount, repos: user.repositories.totalCount, stars: user.repositories.nodes.reduce((sum, repo) => sum + repo.stargazerCount, 0) };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    const files = render(summarise(await load(process.env.GITHUB_REPOSITORY_OWNER)));
    for (const [name, content] of Object.entries(files)) writeFileSync(new URL(`../assets/${name}`, import.meta.url), content);
}
