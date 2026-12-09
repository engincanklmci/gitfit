<!--
One file, zero dependencies. Keep the diff readable and say what changed in the
scoring model, because that is the part people argue about.
-->

**What changes**


**Why it improves the report**


**Verification**
Run the audit against at least three different profile shapes and paste the score
lines:

```bash
node gitfit.js <a-small-individual-profile> --quiet
node gitfit.js <a-large-individual-profile> --quiet
node gitfit.js <an-organization> --quiet
node gitfit.js <does-not-exist-1234> ; echo "exit=$?"
```

- [ ] Scores stay inside 0–100 and the weights still sum to 100
- [ ] A profile without a README scores `0/1` instead of crashing
- [ ] An unknown login still exits with code `2` and one clear message
- [ ] `--json` output remains valid and keeps its existing keys
- [ ] No dependency added, no second file added
- [ ] README documents the change, in English and Turkish

Closes #
