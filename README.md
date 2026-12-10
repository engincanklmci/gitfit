# gitfit

**Audit a GitHub profile the way a hiring manager actually reads it.**

One file, zero dependencies, no install, no account. Point it at any login and it
returns a score out of 100 plus the fixes ranked by how much each one is worth.

```bash
node gitfit.js your-username
```

<p>
  <img alt="node 18+" src="https://img.shields.io/badge/node-%3E%3D18-3c873a?style=for-the-badge&logo=node.js&logoColor=white">
  <img alt="zero dependencies" src="https://img.shields.io/badge/dependencies-0-b8912d?style=for-the-badge">
  <img alt="single file" src="https://img.shields.io/badge/one%20file-13%20KB-7c6ff0?style=for-the-badge">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2f855a?style=for-the-badge">
  <img alt="quality workflow passing" src="https://github.com/engincanklmci/gitfit/actions/workflows/quality.yml/badge.svg">
</p>

<p align="center">
  <img src="docs/social.png" alt="gitfit social card: a GitHub profile scored 86 out of 100 across nine weighted checks" width="100%">
</p>

---

## Why this exists

GitHub gives you a numeric star count and nothing else. It never tells you that
your best repository has no description, that half your grid is forks, or that a
recruiter spent nine seconds on the page before moving on.

`gitfit` scores the page instead of the code. It answers a narrow, useful
question: **if someone opens your profile right now, what do they learn about
you?** Everything below is derived from public API data — no opinions about your
architecture, no linting, no style debate.

## What it looks like

```
engincanklmci (User) — solid a recruiter sees a real engineer here
  Engincan Kelemci
  6 repos · 0 followers · 5 non-fork non-archived

score  ████████░░  82/100

checks
  ██████████ profile fields filled            5/5 /15p
  ██████████ profile README exists            1/1 /10p
  ████████░░ showcase repos described         4/5 /20p
  ██████████ showcase repos tagged            5/5 /15p
  ██████████ showcase repos have files        5/5 /10p
  ██░░░░░░░░ showcase repos licensed          1/5 /5p
  ██████████ grid stays curated           100% live /5p
  ██████████ pushed in the last year          4/4 /10p
  ████████░░ pinned repositories              5/6 /10p

fixes, highest impact first
   1. Add a LICENSE file. Without one, technically nobody may use the
      code — including you, at work.                    (+4p · repos licensed)
   2. Write a one-sentence description on every repo a visitor could
      open: what it is, and what makes it non-obvious.   (+4p · repos described)

https://github.com/engincanklmci
```

The ordered fix list is the point. A score without a next action is trivia.

## Install

Nothing to install — the script is the package.

```bash
# run it straight from GitHub
npx github:engincanklmci/gitfit your-username

# or grab the single file
curl -sO https://raw.githubusercontent.com/engincanklmci/gitfit/main/gitfit.js
node gitfit.js your-username
```

If you have `gh` configured, or export a token, the pin check unlocks:

```bash
GITHUB_TOKEN=ghp_xxx node gitfit.js your-username
```

## Options

| Flag | Effect |
| --- | --- |
| `--json` | Machine-readable output — pipe it into `jq`, a CI step, a dashboard |
| `--token <pat>` | Unlocks the pinned-repository check (GraphQL); also raises the rate limit |
| `--top <n>` | How many weak repositories to list (default `6`) |
| `--quiet` | Score plus the top three fixes, nothing else |
| `-h`, `--help` | Usage |
| `-V`, `--version` | Print the version |

Environment: `GITHUB_TOKEN` or `GH_TOKEN` are both read, so an existing
`gh auth login` session works without extra flags.

### Exit codes

Designed to gate a CI job on profile quality:

| Code | Meaning |
| --- | --- |
| `0` | Score is 70 or above |
| `1` | Score is below 70 |
| `2` | Could not run — bad login, rejected token, network failure |

```yaml
# .github/workflows/profile.yml
- run: npx github:engincanklmci/gitfit ${{ github.actor }} --quiet
```

## How the score is built

Nine checks, 100 points. Each one is a ratio, so a partially-done profile gets
partial credit instead of zero.

| Check | Points | What it measures |
| --- | ---: | --- |
| Showcase repos described | 20 | Non-trivial `description` on the repositories a visitor can reach |
| Showcase repos tagged | 15 | At least one topic — the only discovery surface GitHub gives a repo |
| Profile fields filled | 15 | Name, Bio, Company, Blog, Location |
| Profile README exists | 10 | A repository named after your login |
| Showcase repos have files | 10 | Nothing empty and unpushed in the visible grid |
| Pushed in the last year | 10 | Recent activity on at least four live repositories |
| Pinned repositories | 10 | Six pins, deliberately chosen (token required) |
| Showcase repos licensed | 5 | A detected `license` object |
| Grid stays curated | 5 | The share of your repositories that are neither forks nor archived |

Two rules shape which repositories count. **Forks and archived repositories are
excluded** from the showcase checks — they are reading material, not your work —
and **targets are capped at ten**, because a profile is judged on its best
handful, not its long tail. A person with 900 well-described repositories is not
penalised for the arithmetic.

`profile README exists` probes `GET /repos/{login}/{login}/readme` rather than a
user field, because the REST user object does not expose one.

## Limits, honestly

- **It measures packaging, not skill.** A polished profile built on toy projects
  scores well. That is a fact about first impressions, not a compliment.
- **GitHub's own data is thin.** `size` is `0` for small repositories and the user
  object has no README flag, so file presence is inferred from `size` and
  `pushed_at` together.
- **Pins need a token.** `pinnedItems` is GraphQL-only. Without one the check
  reports `unknown` and its ten points stay unearned — the fix list tells you so
  rather than silently guessing.
- **Rate limits are real.** Unauthenticated is 60 requests/hour per IP, which is
  a few audits. With a token it is 5,000.
- **Repositories are read up to 1,000 deep** (ten pages). Beyond that the fetch
  stops and the remaining long tail is not counted.

## Accuracy notes

Organizations work: the GraphQL root field switches to `organization` when the
account type is not `User`. Accounts without a profile README score `0/1` on that
check instead of crashing — a 404 there is a finding, not an error.

## Tech

Node 18+, `fetch`, and nothing else. No build step, no lockfile, no telemetry.
The whole tool is one readable file — read it, change the weights, ship your own
threshold.

---

## Türkçe

**gitfit, GitHub profilini bir işe alım uzmanının gözünden puanlar.** Kodunuza
değil, profil sayfanızın dışarıya nasıl göründüğüne bakar. Tek dosya, sıfır
bağımlılık, kurulum yok — `node gitfit.js kullanıcı-adı` yeter.

Yüz üzerinden bir puan verir ve en çok puanı getirecek düzeltmeleri sıraya
koyar: açıklaması eksik depolar, etiket (topic) kullanılmayan sayfalar, boş
kalmış profil alanları, sabitlenmemiş vitrin. Dokuz kontrol, 100 puan:
vitrin repolarının açıklamaları 20, etiketler 15, profil alanları 15, profil
README'si 10, dosya varlığı 10, son bir yıldaki hareket 10, sabitlemeler 10,
lisans 5, grid temizliği 5.

Çatal (fork) ve arşivlenmiş depolar vitrin sayılmaz; hedefler on ile sınırlıdır,
böylece yüzlerce deposu olan biri cezalandırılmaz. `--json` ile CI'a bağlayabilir,
çıkış koduyla (0 = 70 ve üzeri, 1 = altında, 2 = çalışamadı) bir action'a kapı
yapabilirsiniz. Sabitlenmiş depolar kontrolü yalnızca token ile çalışır.

Ölçtüğü şey ambalaj, yetenek değil — bunu bilerek kullanın.

---

## Related work

- [Cafe Rush](https://github.com/engincanklmci/cafe-rush) — a bilingual arcade game in one HTML file
- [readmefit](https://github.com/engincanklmci/readmefit) — the sibling tool: scores a README /100 and ranks the fixes
- [shiplog](https://github.com/engincanklmci/shiplog) — turns a git log into the CHANGELOG this repo ships
- [engincanklmci.github.io](https://engincanklmci.github.io) — the bilingual portfolio this CLI is written about
- [Smart Planner](https://github.com/engincanklmci/smart-planner) — a multi-tenant booking and CRM backend
- [Aura Daily Flow](https://github.com/engincanklmci/aura-daily-flow) — a client-side daily health tracker

## Contributing

One file, no dependencies — run `node --check gitfit.js` before anything else.

```bash
git clone https://github.com/engincanklmci/gitfit.git
cd gitfit
node gitfit.js --help
node gitfit.js your-username --json
```

Three rules keep the score worth reading:

- The weights must still sum to 100 after any change; the bar chart is drawn from them.
- A check that could not run returns `null` and prints `unknown`. Guessing a pass is worse than admitting a gap.
- The token goes to `api.github.com` and nowhere else, and is never echoed into output or error text.

The most useful bug report is a `--json` payload with the profile score you disagree with.

## License

MIT — see [LICENSE](LICENSE).
