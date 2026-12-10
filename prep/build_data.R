#!/usr/bin/env Rscript
# rGdle data pipeline: Neale Lab UKBB LDSC h2 topline + rg collection -> public/data JSON.
#
# Usage (from the project root):
#   Rscript prep/build_data.R
#
# Inputs live in prep/raw/:
#   ukb31063_h2_topline.02Oct2019.tsv.gz   (h2 topline)
#   any file whose name contains "rg" or "geno_correlation" (the rg collection: .Rdata, tsv, or tsv.gz)
# Override with env vars RGDLE_H2_FILE / RGDLE_RG_FILE.

suppressPackageStartupMessages({
  library(data.table)
  library(jsonlite)
})

FAMILY_RG <- 0.95      # every pair inside a family has rg >= this
H2_Z_KEEP <- 4         # kept phenotypes: medium/high confidence, h2 z > 4
H2_Z_ANSWER <- 7       # answer candidates: high confidence, h2 z > 7

DOMAINS <- c(
  "Mood & personality", "Sleep & energy", "Pain & general health", "Lung function",
  "Immune & allergy", "Heart & blood pressure", "Lipids & metabolism", "Blood cells",
  "Body size", "Pigmentation & hair", "Diet & lifestyle", "Cognition & education"
)

root <- getwd()
if (!dir.exists(file.path(root, "prep"))) stop("Run from the project root (the folder containing prep/).")
raw_dir <- file.path(root, "prep", "raw")
curation_path <- file.path(root, "prep", "curation.csv")
out_dir <- file.path(root, "public", "data", "families")  # family-level output; the game itself reads concepts (prep/build_concepts.R)
dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)

# ---- locate inputs ---------------------------------------------------------

h2_file <- Sys.getenv("RGDLE_H2_FILE", file.path(raw_dir, "ukb31063_h2_topline.02Oct2019.tsv.gz"))
if (!file.exists(h2_file)) stop("h2 topline not found: ", h2_file,
                                "\nDownload it from https://nealelab.github.io/UKBB_ldsc/downloads.html into prep/raw/.")

rg_file <- Sys.getenv("RGDLE_RG_FILE", "")
if (rg_file == "") {
  cands <- list.files(raw_dir, recursive = TRUE, full.names = TRUE)
  cands <- cands[grepl("(geno_correlation|(^|[^a-z])rg([^a-z]|$)|correlation)", tolower(basename(cands)))]
  cands <- cands[!grepl("h2_", basename(cands))]
  cands <- cands[!grepl("\\.(zip|html?)$", tolower(cands))]
  if (length(cands) == 0) stop("No rg file found in prep/raw/ (expected a name containing 'rg' or 'geno_correlation').",
                               "\nDownload the rg collection from tinyurl.com/UKBB-rg into prep/raw/.")
  # Prefer the full (not significance-filtered) collection, then the largest file.
  full <- cands[!grepl("sig", tolower(basename(cands)))]
  if (length(full)) cands <- full
  rg_file <- cands[which.max(file.size(cands))]
}
cat("h2 file:", h2_file, "\n")
cat("rg file:", rg_file, "\n\n")

read_any <- function(path) {
  if (grepl("\\.(rdata|rda)$", tolower(path))) {
    # The rg website's own data (github astheeggeggs/UKBB_ldsc_r2) ships as .Rdata holding one table.
    env <- new.env()
    objs <- load(path, envir = env)
    tabs <- objs[vapply(objs, function(o) is.data.frame(env[[o]]), logical(1))]
    if (!length(tabs)) stop("No data frame found in ", path)
    cat("loaded object '", tabs[1], "' from ", basename(path), "\n", sep = "")
    return(as.data.table(env[[tabs[1]]]))
  }
  fread(path, na.strings = c("", "NA", "NaN", "nan", "None", "null"), showProgress = FALSE)
}

# Step 1: read and print column names before any logic.
h2 <- read_any(h2_file)
cat("h2 columns (", nrow(h2), " rows):\n  ", paste(names(h2), collapse = ", "), "\n\n", sep = "")
rg_raw <- read_any(rg_file)
cat("rg columns (", nrow(rg_raw), " rows):\n  ", paste(names(rg_raw), collapse = ", "), "\n\n", sep = "")

find_col <- function(dt, patterns, what, required = TRUE) {
  nm <- names(dt)
  for (p in patterns) {
    hit <- nm[grepl(p, nm, ignore.case = TRUE, perl = TRUE)]
    if (length(hit)) return(hit[1])
  }
  if (required) stop("Could not find a column for ", what, " among: ", paste(nm, collapse = ", "),
                     "\nEdit the patterns in find_col() calls in prep/build_data.R.")
  NA_character_
}

# ---- h2: filter phenotypes -------------------------------------------------

c_pheno <- find_col(h2, c("^phenotype$", "^pheno$", "^phen$", "^trait$", "^id$"), "h2 phenotype code")
c_desc <- find_col(h2, c("^description$", "^desc", "^phenotype_description$", "^name$"), "h2 description")
c_conf <- find_col(h2, c("^confidence$", "confidence"), "h2 confidence")
c_h2z <- find_col(h2, c("^h2_z$", "^h2z$", "h2.*_z$"), "h2 z")
c_sex <- find_col(h2, c("^sex$"), "sex", required = FALSE)

h2 <- data.table(
  code = as.character(h2[[c_pheno]]),
  description = as.character(h2[[c_desc]]),
  confidence = tolower(as.character(h2[[c_conf]])),
  h2_z = as.numeric(h2[[c_h2z]]),
  sex = if (is.na(c_sex)) "both_sexes" else as.character(h2[[c_sex]])
)
cat("h2 confidence levels:", paste(sort(unique(h2$confidence)), collapse = ", "), "\n")
if (!is.na(c_sex)) cat("h2 sex levels:", paste(sort(unique(h2$sex)), collapse = ", "), "\n")
h2 <- h2[sex %in% c("both_sexes", "both", "Both", "all")]
kept <- h2[confidence %in% c("medium", "high") & !is.na(h2_z) & h2_z > H2_Z_KEEP]
kept <- unique(kept, by = "code")
kept[, answer_candidate := confidence == "high" & h2_z > H2_Z_ANSWER]
cat("phenotypes kept (medium/high, h2 z >", H2_Z_KEEP, "):", nrow(kept), "\n\n")

# ---- rg: long table -> symmetric matrices ----------------------------------

c_p1 <- find_col(rg_raw, c("^p1$", "^phenotype_?1$", "^pheno_?1$", "^trait_?1$", "^id_?1$", "^phen_?1$", "1$"), "rg phenotype 1")
c_p2 <- find_col(rg_raw, c("^p2$", "^phenotype_?2$", "^pheno_?2$", "^trait_?2$", "^id_?2$", "^phen_?2$", "2$"), "rg phenotype 2")
c_rg <- find_col(rg_raw, c("^rg$", "^r_g$", "^genetic_correlation$", "^rho$"), "rg")
c_se <- find_col(rg_raw, c("^se$", "^rg_se$", "^se_rg$", "^r_g_se$"), "rg SE")
cat("rg columns used: p1 =", c_p1, ", p2 =", c_p2, ", rg =", c_rg, ", se =", c_se, "\n")

# Phenotype ids in rg files are sometimes file paths, e.g. ".../50_irnt.ldsc.imputed_v3.both_sexes.tsv.bgz".
norm_code <- function(x) {
  x <- basename(as.character(x))
  x <- sub("\\.(ldsc|gwas|imputed_v3).*$", "", x)
  x <- sub("\\.(tsv|txt|sumstats)(\\.b?gz)?$", "", x)
  x
}
sex_of <- function(x) {
  x <- tolower(as.character(x))
  ifelse(grepl("female", x), "female", ifelse(grepl("(^|[._])male", x), "male", "both_sexes"))
}

rgl <- data.table(
  p1_raw = as.character(rg_raw[[c_p1]]), p2_raw = as.character(rg_raw[[c_p2]]),
  rg = suppressWarnings(as.numeric(rg_raw[[c_rg]])), se = suppressWarnings(as.numeric(rg_raw[[c_se]]))
)
rm(rg_raw)
rgl <- rgl[sex_of(p1_raw) == "both_sexes" & sex_of(p2_raw) == "both_sexes"]
rgl[, `:=`(p1 = norm_code(p1_raw), p2 = norm_code(p2_raw))]
cat("example rg ids:", paste(head(unique(rgl$p1), 5), collapse = ", "), "\n")
# The rg release drops the "_irnt" suffix of inverse-rank-normalised continuous traits (e.g. "102" for "102_irnt").
irnt_fix <- function(x) ifelse(!(x %in% kept$code) & paste0(x, "_irnt") %in% kept$code, paste0(x, "_irnt"), x)
rgl[, `:=`(p1 = irnt_fix(p1), p2 = irnt_fix(p2))]

matched <- mean(unique(c(rgl$p1, rgl$p2)) %in% kept$code)
cat(sprintf("share of rg ids found among kept h2 phenotypes: %.1f%%\n", 100 * matched))
if (!any(rgl$p1 %in% kept$code)) stop("No rg phenotype ids match the h2 'phenotype' codes. Check norm_code().")

rgl <- rgl[p1 %in% kept$code & p2 %in% kept$code & p1 != p2]
codes <- copy(kept$code)  # copy: setorder(kept) below reorders by reference and would scramble shared vectors
n <- length(codes)
ix <- setNames(seq_len(n), codes)
RG <- matrix(NA_real_, n, n, dimnames = list(codes, codes))
SE <- RG
i1 <- ix[rgl$p1]; i2 <- ix[rgl$p2]
# Fill both triangles; if a pair appears twice, the later row wins for both cells.
RG[cbind(i1, i2)] <- rgl$rg; RG[cbind(i2, i1)] <- rgl$rg
SE[cbind(i1, i2)] <- rgl$se; SE[cbind(i2, i1)] <- rgl$se
RG[!is.finite(RG)] <- NA
SE[!is.finite(SE)] <- NA
SE[is.na(RG)] <- NA
RG <- pmin(pmax(RG, -1), 1)
diag(RG) <- 1; diag(SE) <- 0
# Cache the phenotype-level matrices for prep/build_concepts.R.
dir.create(file.path(root, "prep", "cache"), showWarnings = FALSE)
saveRDS(list(RG = RG, SE = SE, kept = copy(kept)), file.path(root, "prep", "cache", "neale_matrices.rds"))
cat(sprintf("pairs estimated: %d of %d (%.1f%%)\n\n", sum(!is.na(RG[upper.tri(RG)])),
            n * (n - 1) / 2, 100 * mean(!is.na(RG[upper.tri(RG)]))))

# ---- families --------------------------------------------------------------

D <- 1 - RG
D[is.na(D)] <- 2            # unestimated pairs never merge
hc <- hclust(as.dist(D), method = "complete")
cl <- cutree(hc, h = 1 - FAMILY_RG)
kept[, cluster := cl[code]]
setorder(kept, cluster, -h2_z)
fam <- kept[, .(
  rep_code = code[1],
  codes = paste(code, collapse = ";"),
  ukb_description = description[1],
  member_descriptions = paste(description, collapse = " | "),
  h2_z = h2_z[1],
  answer_candidate = any(answer_candidate)
), by = cluster]

# ---- automatic names and domains ------------------------------------------

clean_name <- function(d) {
  x <- d
  x <- sub("^Non-cancer illness code,? self-reported: ", "", x, ignore.case = TRUE)
  x <- sub("^Cancer code,? self-reported: ", "", x, ignore.case = TRUE)
  x <- sub("^Diagnoses - (main|secondary) ICD10: [A-Z][0-9]+(\\.[0-9]+)? ", "", x, ignore.case = TRUE)
  x <- sub("^Treatment/medication code: ", "Takes ", x, ignore.case = TRUE)
  x <- sub("^Operation code: ", "Operation: ", x, ignore.case = TRUE)
  x <- sub("^Job SOC coding: ", "Job: ", x, ignore.case = TRUE)
  x <- sub("^Qualifications: ", "Qualification: ", x, ignore.case = TRUE)
  x <- sub("^Illnesses of (father|mother|siblings): ", "\\1 had ", x, ignore.case = TRUE)
  x <- sub("^Vascular/heart problems diagnosed by doctor: ", "", x, ignore.case = TRUE)
  x <- sub("^Blood clot, DVT, bronchitis, emphysema, asthma, rhinitis, eczema, allergy diagnosed by doctor: ", "", x, ignore.case = TRUE)
  x <- sub("^Medication for [^:]+: ", "Takes ", x, ignore.case = TRUE)
  x <- sub("^Pain type\\(s\\) experienced in last month: ", "Pain in last month: ", x, ignore.case = TRUE)
  x <- sub("^Types of physical activity in last 4 weeks: ", "Activity: ", x, ignore.case = TRUE)
  x <- sub("^Mouth/teeth dental problems: ", "Dental: ", x, ignore.case = TRUE)
  x <- sub("^Sources of admission to hospital ", "", x, ignore.case = TRUE)
  x <- sub("\\.$", "", gsub("\\s+", " ", trimws(x)))
  x <- sub("^(.)", "\\U\\1", x, perl = TRUE)
  x
}

# Rules are tried top to bottom and the first match wins, so order matters
# (blood cells before heart, asthma before lung, a few early overrides for words like "walking").
DOMAIN_RULES <- list(
  c("Diet & lifestyle", "food weight"),
  c("Pain & general health", "^diseases of|glasses|contact lens|chest pain|leg pain|paracetamol|ibuprofen|codeine|co-codamol|diclofenac|omeprazole|laxative"),
  c("Mood & personality", "episode of depression"),
  c("Lipids & metabolism", "glycated|\\((n|m|u)mol/l\\)|\\(g/l\\)|\\(u/l\\)|\\(mg/l\\)|in urine"),
  c("Blood cells", "blood cell|corpuscular|haemoglobin|hemoglobin|haematocrit|hematocrit|platelet|reticulocyte|lymphocyte|neutrophil|monocyte|eosinophil|basophil|sphered cell|red cell distribution"),
  c("Pigmentation & hair", "hair colour|skin colour|tanning|sunburn|balding|hair/balding|facial ageing|freckl|sun/uv|solarium"),
  c("Heart & blood pressure", "blood clot|\\bdvt\\b"),
  c("Immune & allergy", "asthma|hayfever|hay fever|allergic|allergy|eczema|dermatitis|psoriasis|rheumatoid|hypothyroid|hyperthyroid|thyroxine|levothyroxine|coeliac|celiac|crohn|colitis|multiple sclerosis|lupus|vitiligo|ankylosing|salbutamol|inhaler|antihistamine"),
  c("Lung function", "cough|phlegm|sputum|spirometry|forced vital capacity|forced expiratory|fev1|fvc|peak expiratory|expiratory flow|wheez|shortness of breath|emphysema|bronchitis|copd|chronic obstructive"),
  c("Heart & blood pressure", "pulse wave|circulatory|veins|lymphatic|blood pressure|hypertension|pulse rate|heart(?!burn)|angina|myocardial|cardiac|atrial|arterial|vascular|varicose|venous|thrombo|stroke|amlodipine|ramipril|bendroflumethiazide|lisinopril|atenolol|bisoprolol|aspirin"),
  c("Lipids & metabolism", "apolipoprotein|apoliprotein|shbg|testosterone|igf-1|c-reactive|aminotransferase|glutamyltransferase|^urea|creatinine|albumin|total protein|phosphate|gallbladder|biliary|pancrea|cholesterol|statin|lipid|triglyceride|diabetes|glucose|hba1c|insulin|metformin|gout|urate|allopurinol|gallstone|cholecyst"),
  c("Body size", "ankle spacing|grip strength|fitness test|height|weight|body mass|bmi|waist|hip circumference|\\bfat\\b|fat mass|fat percentage|fat-free|impedance|body water|basal metabolic|body size|bone mineral|heel bone|\\bbmd\\b|trunk|whole body|birth weight|arm predicted|leg predicted"),
  c("Sleep & energy", "sleep|insomnia|snoring|chronotype|morning/evening|daytime dozing|napping|getting up in morning|tiredness|lethargy|nap during day"),
  c("Mood & personality", "worri|worry|loss of interest|lack of interest|life not worth|life is meaningful|mental distress|foreboding|stressful experience|as a child|partner or ex-partner|victim of|confid|poor appetite or overeating|speed/amount of moving|neuroticism|miserable|irritab|fed-up|worrier|anxious|anxiety|nervous|nerves|tense|highly strung|lonel|guilt|mood swing|depress|risk taking|happiness|satisfaction|hurt feelings|embarrassment|psychiatrist|unenthusiasm|disinterest|self-harm|bipolar|schizo|mania"),
  c("Diet & lifestyle", "^energy$|portion size|food weight|^iron$|^potassium$|^magnesium$|hot drink|never eat|diy|outdoors|mobile phone|leisure/social|transport|commuting|walks|stair climbing|cannabis|intercourse|drive faster|friend/family|alcohol|smok|tobacco|cigar|coffee|\\btea\\b|intake|cereal|bread|cheese|fruit|vegetable|salt|milk|spread|fish|meat|beef|lamb|pork|poultry|diet|vitamin|supplement|physical activity|walking|walked|exercise|vigorous|moderate activity|television|computer|driving|sexual|cups of|glasses of|pints|wine|beer|spirits|fried|cooked|salad|water intake|caffeine"),
  c("Cognition & education", "^fi[0-9]|digits remembered|matches in round|time to complete round|snap-button|time to answer|duration screen displayed|number of attempts|employment|working week|job involves|job coding|workplace|accommodation|own or rent|household|private healthcare|current address|qualification|education|college|university|fluid intelligence|reaction time|pairs matching|prospective memory|symbol digit|trail making|numeric memory|job:|job soc|occupation|income|townsend|deprivation"),
  c("Pain & general health", "neoplasm|cancer|screening|hospital|icdmain|disorders|dorsalgia|haemorrhoid|reflux|oesophag|diverticular|haematuria|urinary|injury|symptoms, signs|osteoporosis|prescription medications|spherical power|meridian|cylindrical|asymmetry|logmar|intra-ocular|corneal|volume level|noisy|loud music|bereavement|deformities|age at death|menopause|contraceptive|live birth|hormone-replacement|breastfed|pain|\\bache|headache|migraine|overall health|long-standing illness|disability|number of self-reported|number of operations|number of treatments|hearing|cataract|glaucoma|myopia|osteoarthritis|arthritis|arthrosis|hernia|operation|dental|teeth|dentures|falls|fracture|sciatica|back|knee|hip replacement|tinnitus|eye|illness")
)
stopifnot(all(vapply(DOMAIN_RULES, `[`, "", 1) %in% DOMAINS))
auto_domain <- function(text) {
  t <- tolower(text)
  out <- rep("UNASSIGNED", length(t))
  for (rule in DOMAIN_RULES) {
    hit <- out == "UNASSIGNED" & grepl(rule[2], t, perl = TRUE)
    out[hit] <- rule[1]
  }
  out
}

fam[, display_name := clean_name(ukb_description)]
# Stripping a field prefix can leave a bare or duplicated answer ("None of the above"); fall back to the full title.
fam[grepl("^(takes )?none of the above", display_name, ignore.case = TRUE) |
      duplicated(tolower(display_name)) | duplicated(tolower(display_name), fromLast = TRUE),
    display_name := ukb_description]
# Classify on the cleaned name first, so a long multi-option field prefix doesn't decide the wedge.
fam[, domain := auto_domain(display_name)]
fam[domain == "UNASSIGNED", domain := auto_domain(ukb_description)]
fam[, `:=`(synonyms = "", familiar = FALSE, answerable = answer_candidate)]
fam[, include := domain != "UNASSIGNED"]

# ---- merge with existing curation (manual edits win) -----------------------

manual_cols <- c("display_name", "synonyms", "domain", "familiar", "answerable", "include")
fam[, family_id := NA_integer_]
fam[, (manual_cols) := lapply(.SD, as.character), .SDcols = manual_cols]
if (file.exists(curation_path)) {
  old <- fread(curation_path, colClasses = "character", na.strings = NULL)
  cat("existing curation.csv rows:", nrow(old), "\n")
  old[, family_id := as.integer(family_id)]
  old_code_sets <- strsplit(old$codes, ";", fixed = TRUE)
  used <- logical(nrow(old))
  for (i in seq_len(nrow(fam))) {
    j <- match(fam$codes[i], old$codes)
    if (is.na(j) || used[j]) {
      # Fall back to the old family that contains this family's representative code.
      j <- which(!used & vapply(old_code_sets, function(s) fam$rep_code[i] %in% s, logical(1)))[1]
    }
    if (!is.na(j)) {
      used[j] <- TRUE
      set(fam, i, "family_id", old$family_id[j])
      for (cc in manual_cols) set(fam, i, cc, old[[cc]][j])
    }
  }
  if (any(!used)) cat("dropped", sum(!used), "curation rows whose families no longer exist\n")
}
fam[, `:=`(
  familiar = as.logical(toupper(as.character(familiar))),
  answerable = as.logical(toupper(as.character(answerable))),
  include = as.logical(toupper(as.character(include)))
)]
fam[is.na(familiar), familiar := FALSE]
fam[is.na(answerable), answerable := FALSE]
fam[is.na(include), include := FALSE]
next_id <- if (all(is.na(fam$family_id))) 0L else max(fam$family_id, na.rm = TRUE) + 1L
new_rows <- which(is.na(fam$family_id))
if (length(new_rows)) fam[new_rows, family_id := next_id + seq_along(new_rows) - 1L]
setorder(fam, family_id)

# A family with no estimated rg to any other kept phenotype cannot be placed on the board.
n_est <- rowSums(!is.na(RG[fam$rep_code, , drop = FALSE])) - 1
if (any(n_est == 0 & fam$include)) {
  cat("excluding", sum(n_est == 0 & fam$include), "families with no estimated rg pairs\n")
  fam[n_est == 0, include := FALSE]
}

bad_domain <- fam[include == TRUE & !(domain %in% DOMAINS)]
if (nrow(bad_domain)) {
  cat("WARNING: excluding", nrow(bad_domain), "included families with a domain outside the 12 wedges:",
      paste(head(unique(bad_domain$domain), 5), collapse = "; "), "\n")
  fam[include == TRUE & !(domain %in% DOMAINS), include := FALSE]
}

fwrite(fam[, .(family_id, codes, ukb_description, display_name, synonyms, domain,
               familiar = toupper(familiar), answerable = toupper(answerable), include = toupper(include))],
       curation_path)
cat("wrote", curation_path, "\n")

# ---- outputs ---------------------------------------------------------------

inc <- fam[include == TRUE]
rep_ix <- ix[inc$rep_code]
RGo <- round(RG[rep_ix, rep_ix, drop = FALSE], 3)
SEo <- round(SE[rep_ix, rep_ix, drop = FALSE], 3)
dimnames(RGo) <- NULL; dimnames(SEo) <- NULL

# Acceptance checks on the written matrix.
stopifnot(isTRUE(all.equal(RGo, t(RGo))), all(diag(RGo) == 1),
          all(RGo[!is.na(RGo)] >= -1 & RGo[!is.na(RGo)] <= 1))
cat("rg matrix checks: symmetric, diagonal 1, within [-1, 1] -- OK\n")

split_syn <- function(s) {
  s <- trimws(unlist(strsplit(ifelse(is.na(s), "", s), "[|;]")))
  s[nzchar(s)]
}
traits <- lapply(seq_len(nrow(inc)), function(i) list(
  id = inc$family_id[i],
  codes = I(strsplit(inc$codes[i], ";", fixed = TRUE)[[1]]),
  name = inc$display_name[i],
  description = inc$ukb_description[i],
  members = I(strsplit(inc$member_descriptions[i], " | ", fixed = TRUE)[[1]]),
  synonyms = I(split_syn(inc$synonyms[i])),
  domain = inc$domain[i],
  answerable = isTRUE(inc$answerable[i]),
  familiar = isTRUE(inc$familiar[i]),
  h2_z = round(inc$h2_z[i], 2)
))
write_json(traits, file.path(out_dir, "traits.json"), auto_unbox = TRUE, pretty = FALSE)
mat_list <- function(M) lapply(seq_len(nrow(M)), function(i) I(M[i, ]))
write_json(list(ids = I(inc$family_id), rg = mat_list(RGo), se = mat_list(SEo)),
           file.path(out_dir, "rg.json"), auto_unbox = TRUE, na = "null", digits = NA)
cat("wrote", file.path(out_dir, "traits.json"), "and rg.json\n\n")

cat("==== counts ====\n")
cat("phenotypes kept:     ", nrow(kept), "\n")
cat("families:            ", nrow(fam), "\n")
cat("answerable families: ", sum(fam$answerable), " (included: ", sum(inc$answerable), ")\n", sep = "")
cat("answer pool (familiar & answerable, included):", sum(inc$answerable & inc$familiar), "\n")
cat("unassigned domains:  ", sum(fam$domain == "UNASSIGNED"), "\n")
cat("included families:   ", nrow(inc), "\n")
cat("included per domain:\n")
print(inc[, .N, by = domain][order(match(domain, DOMAINS))])
