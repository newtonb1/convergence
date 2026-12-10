# Convergence (formerly rGdle) prototype

Guess the hidden UK Biobank trait. Each guess lands at a distance set by its genetic correlation (rg) with the answer,
from the Neale Lab UKBB LDSC release.

## Run

```bash
npm install
npm run dev            # http://localhost:5173 (listens on 0.0.0.0)
```

Modes: **Daily** (default), **Free play** (button), **Debug**: `?answer=<concept id>` (the `id` column in prep/concepts.csv) fixes the answer, `?debug=1` opens the debug panel.
Play-test overrides: `?scale=sqrt`, `?anchors=3..5`, `?hint=5,10` (guesses before hint 1 and hint 2; `?hint=0` = off).

Hints: after `HINT1_AFTER` guesses (5) the answer's wedge lights up and a few other traits in it are listed; after
`HINT2_AFTER` (10) the answer's two closest relatives by rg appear on the board as ✦ diamonds.

Search tolerates word endings and typos ("smokes", "colesterol"). Anything that matches nothing costs no guess,
gets a "did you mean", and is logged in this browser; the debug panel lists the log so you can add synonyms.

## Data

Put the inputs in `prep/raw/` (git-ignored):

- `ukb31063_h2_topline.02Oct2019.tsv.gz` (Neale h2 downloads page)
- the rg collection: `geno_correlation_sig.Rdata` (from github astheeggeggs/UKBB_ldsc_r2) or any tsv/tsv.gz with p1, p2, rg, se

```bash
Rscript prep/build_data.R      # Neale files -> phenotype matrices (prep/cache/) + family-level output (public/data/families/, prep/curation.csv)
Rscript prep/build_concepts.R  # prep/concepts.csv -> public/data/traits.json and rg.json, which the game reads
```

### Concepts (what the game uses)

`prep/concepts.csv` is the hand-written list of everyday concepts the player can type (about 200). Edit it and rerun
`build_concepts.R`; no need to rerun `build_data.R`.

- `codes`: Neale phenotype codes separated by `;`. The **first** code is the representative whose rg row the game uses;
  the rest only document what the concept covers (the script flags any with rg < 0.8 to the representative).
- A `-` before a code flips its sign, for fields coded backwards (e.g. `-4526`: happiness is coded 1 = extremely happy).
- `synonyms`: `|`-separated words the autocomplete matches. Only names and synonyms are searched, never UK Biobank titles.
- `answerable`: may be a hidden answer. The script also requires the representative to be high confidence with h2 z > 7
  and prints which concepts it demoted.

The family-level pipeline (`curation.csv`, `seed_curation.R`) from the first prototype still runs but no longer feeds the game.
