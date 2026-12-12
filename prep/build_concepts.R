#!/usr/bin/env Rscript
# Convergence concept layer: prep/concepts.csv + cached Neale matrices -> public/data/traits.json, rg.json.
#
# Usage (from the project root, after prep/build_data.R has run once):
#   Rscript prep/build_concepts.R
#
# concepts.csv is hand-written: one row per everyday concept the player can type.
#   codes      Neale phenotype codes, ";"-separated. The FIRST code is the representative whose rg
#              row the game uses; the others only document what the concept covers.
#              Prefix a code with "-" to flip its sign, for UK Biobank fields coded "backwards"
#              (e.g. happiness, where 1 = extremely happy). rg(-X, Y) = -rg(X, Y) exactly.
#   synonyms   "|"-separated words the autocomplete matches on.
#   answerable TRUE if the concept may be a hidden answer. The script also requires the
#              representative to be high confidence with h2 z > 7, and demotes the rest.
#   description         what was measured, in everyday words (shown in the hover card); may be empty
#   description_status  draft or checked
#   description_note    anything uncertain about how the field was recorded (not shown in the game)

suppressPackageStartupMessages({
  library(data.table)
  library(jsonlite)
})

MEMBER_WARN_RG <- 0.8  # flag members whose rg with the representative is below this
H2_Z_ANSWER <- 7

DOMAINS <- c(
  "Mood & personality", "Sleep & energy", "Pain & general health", "Lung function",
  "Immune & allergy", "Heart & blood pressure", "Lipids & metabolism", "Blood cells",
  "Body size", "Pigmentation & hair", "Diet & lifestyle", "Cognition & education"
)

root <- getwd()
cache <- file.path(root, "prep", "cache", "neale_matrices.rds")
if (!file.exists(cache)) stop("Missing ", cache, ". Run Rscript prep/build_data.R first.")
m <- readRDS(cache)
RG <- m$RG; SE <- m$SE; kept <- m$kept
setkey(kept, code)

con <- fread(file.path(root, "prep", "concepts.csv"), colClasses = "character", na.strings = NULL)
cat("concepts.csv rows:", nrow(con), "\n")
for (col in c("description", "description_status", "description_note")) if (!(col %in% names(con))) con[, (col) := ""]
bad_status <- con[nzchar(description_status) & !(description_status %in% c("draft", "checked"))]
if (nrow(bad_status)) stop("description_status must be draft or checked: ", paste(bad_status$name, collapse = ", "))
stopifnot(!anyDuplicated(con$id), !anyDuplicated(tolower(con$name)))
bad_dom <- con[!(domain %in% DOMAINS)]
if (nrow(bad_dom)) stop("Unknown domain in concepts.csv: ", paste(bad_dom$name, bad_dom$domain, sep = " -> ", collapse = "; "))

parse_codes <- function(s) {
  x <- trimws(strsplit(s, ";", fixed = TRUE)[[1]])
  x <- x[nzchar(x)]
  data.table(code = sub("^-", "", x), sign = ifelse(startsWith(x, "-"), -1, 1))
}

problems <- character()
rows <- list()
seen_codes <- character()
for (i in seq_len(nrow(con))) {
  r <- con[i]
  cc <- parse_codes(r$codes)
  missing <- cc[!(code %in% rownames(RG)), code]
  if (length(missing)) problems <- c(problems, sprintf("%s: codes not among kept phenotypes, ignored: %s", r$name, paste(missing, collapse = ", ")))
  cc <- cc[code %in% rownames(RG)]
  dup <- intersect(cc$code, seen_codes)
  if (length(dup)) stop(r$name, ": code(s) already used by another concept: ", paste(dup, collapse = ", "))
  seen_codes <- c(seen_codes, cc$code)
  if (!nrow(cc)) { problems <- c(problems, sprintf("%s: DROPPED, no usable codes", r$name)); next }
  rep <- cc$code[1]
  n_est <- sum(!is.na(RG[rep, ])) - 1
  if (n_est == 0) { problems <- c(problems, sprintf("%s: DROPPED, representative %s has no rg estimates", r$name, rep)); next }
  # Members should measure the same thing as the representative.
  if (nrow(cc) > 1) {
    mrg <- cc$sign[-1] * cc$sign[1] * RG[rep, cc$code[-1]]
    weak <- which(is.na(mrg) | mrg < MEMBER_WARN_RG)
    for (w in weak) problems <- c(problems, sprintf("%s: member %s has rg %s with representative %s",
                                                   r$name, cc$code[-1][w], format(round(mrg[w], 2)), rep))
  }
  k <- kept[rep]
  answerable <- toupper(r$answerable) == "TRUE"
  if (answerable && !(k$confidence == "high" && k$h2_z > H2_Z_ANSWER)) {
    problems <- c(problems, sprintf("%s: not answerable (representative %s is %s confidence, h2 z %.1f)", r$name, rep, k$confidence, k$h2_z))
    answerable <- FALSE
  }
  rows[[length(rows) + 1]] <- list(
    id = as.integer(r$id), name = r$name, domain = r$domain, rep = rep, sign = cc$sign[1],
    codes = paste0(ifelse(cc$sign < 0, "-", ""), cc$code),
    description = trimws(r$description),
    field = paste0(if (cc$sign[1] < 0) "(sign flipped) " else "", k$description),
    members = kept[cc$code, description],
    synonyms = { s <- trimws(strsplit(r$synonyms, "|", fixed = TRUE)[[1]]); unique(s[nzchar(s)]) },
    answerable = answerable, h2_z = round(k$h2_z, 2)
  )
}

cat("\n==== notes ====\n")
cat(if (length(problems)) paste0("  ", problems, collapse = "\n") else "  none", "\n")

reps <- vapply(rows, `[[`, "", "rep")
signs <- vapply(rows, `[[`, 0, "sign")
RGo <- RG[reps, reps, drop = FALSE] * outer(signs, signs)
SEo <- SE[reps, reps, drop = FALSE]
diag(RGo) <- 1
RGo <- round(RGo, 3); SEo <- round(SEo, 3)
dimnames(RGo) <- NULL; dimnames(SEo) <- NULL
stopifnot(isTRUE(all.equal(RGo, t(RGo))), all(diag(RGo) == 1),
          all(RGo[!is.na(RGo)] >= -1 & RGo[!is.na(RGo)] <= 1))
cat("\nrg matrix checks: symmetric, diagonal 1, within [-1, 1] -- OK\n")

traits <- lapply(rows, function(x) list(
  id = x$id, codes = I(x$codes), name = x$name, description = x$description, field = x$field,
  members = I(x$members), synonyms = I(x$synonyms), domain = x$domain,
  answerable = x$answerable, familiar = TRUE, h2_z = x$h2_z
))
out_dir <- file.path(root, "public", "data")
dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)
write_json(traits, file.path(out_dir, "traits.json"), auto_unbox = TRUE, pretty = FALSE)
mat_list <- function(M) lapply(seq_len(nrow(M)), function(i) I(M[i, ]))
write_json(list(ids = I(vapply(rows, `[[`, 0L, "id")), rg = mat_list(RGo), se = mat_list(SEo)),
           file.path(out_dir, "rg.json"), auto_unbox = TRUE, na = "null", digits = NA)
cat("wrote public/data/traits.json and rg.json\n\n")

dt <- data.table(domain = vapply(rows, `[[`, "", "domain"), answerable = vapply(rows, `[[`, TRUE, "answerable"))
cat("==== counts ====\n")
cat("concepts:          ", length(rows), "\n")
cat("answerable:        ", sum(dt$answerable), "\n")
cat("descriptions:      ", sum(nzchar(con$description)), "of", nrow(con), "(",
    sum(con$description_status == "checked"), "checked )\n")
cat(sprintf("pairs not estimated: %.1f%%\n", 100 * mean(is.na(RGo[upper.tri(RGo)]))))
cat(sprintf("pairs with |rg| < 0.1: %.1f%%\n", 100 * mean(abs(RGo[upper.tri(RGo)]) < 0.1, na.rm = TRUE)))
print(dt[, .(concepts = .N, answerable = sum(answerable)), by = domain][order(match(domain, DOMAINS))])
