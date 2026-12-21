// Generates dist/stats.svg and dist/top-langs.svg from the GitHub GraphQL API.
// Runs in GitHub Actions (Node 20+, no dependencies). Needs GITHUB_TOKEN and GH_USER.
import { mkdir, writeFile } from "node:fs/promises";

const user = process.env.GH_USER;
const token = process.env.GITHUB_TOKEN;
if (!user || !token) throw new Error("GH_USER and GITHUB_TOKEN are required");

const query = `query($login:String!){
  user(login:$login){
    name
    followers{ totalCount }
    repositories(ownerAffiliations:OWNER, isFork:false, privacy:PUBLIC, first:100){
      totalCount
      nodes{ stargazerCount
        languages(first:10, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } } }
    }
    contributionsCollection{
      totalCommitContributions restrictedContributionsCount
      totalPullRequestContributions totalIssueContributions
      contributionCalendar{ totalContributions }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-stats" },
  body: JSON.stringify({ query, variables: { login: user } }),
});
const json = await res.json();
if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json));
const u = json.data.user;
const c = u.contributionsCollection;

const stars = u.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0);
const langs = {};
for (const r of u.repositories.nodes)
  for (const e of r.languages.edges) {
    const l = (langs[e.node.name] ??= { size: 0, color: e.node.color || "#8B949E" });
    l.size += e.size;
  }
const allSize = Object.values(langs).reduce((s, v) => s + v.size, 0) || 1;
const top = Object.entries(langs)
  .filter(([, v]) => v.size / allSize >= 0.005) // hide languages under 0.5%
  .sort((a, b) => b[1].size - a[1].size)
  .slice(0, 6);
const total = top.reduce((s, [, v]) => s + v.size, 0) || 1;

const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
const fmt = (n) => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n));
const style = `<style>.t{font:700 20px 'Segoe UI',Inter,Arial,sans-serif;fill:#F8FAFC}.l{font:500 14px 'Segoe UI',Inter,Arial,sans-serif;fill:#A9B4C6}.v{font:700 22px 'Segoe UI',Inter,Arial,sans-serif;fill:#F8FAFC}.s{font:400 12px 'Segoe UI',Inter,Arial,sans-serif;fill:#64748B}</style>`;
const frame = (w, h, inner, title) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(title)}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0F172A"/><stop offset="1" stop-color="#17153A"/></linearGradient>
<linearGradient id="a" x1="0" x2="1"><stop offset="0" stop-color="#22D3EE"/><stop offset="1" stop-color="#A78BFA"/></linearGradient>${style}</defs>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="16" fill="url(#g)" stroke="#FFFFFF" stroke-opacity="0.10"/>
<rect x="24" y="52" width="48" height="3" rx="1.5" fill="url(#a)"/>
${inner}</svg>`;

const metrics = [
  ["Contributions (1y)", c.contributionCalendar.totalContributions],
  ["Commits (1y)", c.totalCommitContributions + c.restrictedContributionsCount],
  ["Public repos", u.repositories.totalCount],
  ["Pull requests", c.totalPullRequestContributions],
  ["Stars earned", stars],
  ["Followers", u.followers.totalCount],
];
let inner = `<text x="24" y="40" class="t">GitHub Stats</text>`;
metrics.forEach(([label, val], i) => {
  const x = 24 + (i % 2) * 196, y = 92 + Math.floor(i / 2) * 58;
  inner += `<text x="${x}" y="${y}" class="v">${fmt(val)}</text><text x="${x}" y="${y + 20}" class="l">${esc(label)}</text>`;
});
inner += `<text x="${440 - 24}" y="38" text-anchor="end" class="s">Updated ${new Date().toISOString().slice(0, 10)}</text>`;
const statsSvg = frame(440, 250, inner, "GitHub stats");

let li = `<text x="24" y="40" class="t">Top Languages</text>`;
let x = 24;
const barW = 392;
li += `<clipPath id="c"><rect x="24" y="72" width="${barW}" height="10" rx="5"/></clipPath><g clip-path="url(#c)">`;
for (const [, v] of top) { const w = (v.size / total) * barW; li += `<rect x="${x}" y="72" width="${w}" height="10" fill="${v.color}"/>`; x += w; }
li += `</g>`;
top.forEach(([name, v], i) => {
  const cx = 24 + (i % 2) * 196, cy = 116 + Math.floor(i / 2) * 36;
  li += `<circle cx="${cx + 6}" cy="${cy - 5}" r="6" fill="${v.color}"/><text x="${cx + 20}" y="${cy}" class="l"><tspan fill="#E2E8F0" font-weight="600">${esc(name)}</tspan>  ${((v.size / total) * 100).toFixed(1)}%</text>`;
});
const langSvg = frame(440, 250, li, "Top languages");

await mkdir("dist", { recursive: true });
await writeFile("dist/stats.svg", statsSvg);
await writeFile("dist/top-langs.svg", langSvg);
console.log("Wrote dist/stats.svg and dist/top-langs.svg");
