name: Wrong or unfair score
about: A check misreads a profile, or the weighting feels wrong
title: "[scoring] "
labels: bug
assignees: engincanklmci
---

**Profile audited**
Paste the login. Public profiles only — this tool never reads private data.

**Command and version**
```bash
node gitfit.js <login> --json
```

**What the report said**


**What it should have said**


**Evidence**
Run `gh api /users/<login>` and `gh api "/users/<login>/repos?per_page=100"` and
paste the fields involved. Because every check derives from public API data, a
disagreement is usually a field GitHub returns differently than expected.

**Environment**
- OS:
- Node version (`node -v`):
- Token used: yes / no (a token unlocks the pin check)
