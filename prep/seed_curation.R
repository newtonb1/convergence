#!/usr/bin/env Rscript
# One-off first pass of manual curation: marks well-known traits as familiar (and answerable),
# tidies their display names and adds search synonyms. Edits prep/curation.csv in place;
# build_data.R keeps these edits on later runs. Safe to rerun.
#
#   Rscript prep/build_data.R && Rscript prep/seed_curation.R && Rscript prep/build_data.R

suppressPackageStartupMessages(library(data.table))
path <- "prep/curation.csv"
cur <- fread(path, colClasses = "character", na.strings = NULL)

# ukb_description, display name ("" keeps the current one), synonyms (| separated)
seed <- fread(sep = ",", quote = "\"", header = TRUE, text = '
ukb_description,display_name,synonyms
"Mood swings","",moodiness
"Miserableness","",misery|unhappy
"Irritability","",irritable|grumpy
"Worrier / anxious feelings","Worrier / anxious",anxiety|worry
"Tense / \'highly strung\'","Tense / highly strung",stress|nervous
"Non-cancer illness code, self-reported: depression","Depression",MDD|major depressive disorder|low mood
"Neuroticism score","",neurotic|personality|emotional instability
"Loneliness, isolation","Loneliness",lonely|isolation|social isolation
"Risk taking","",risk tolerance|thrill seeking
"Happiness","",happy|wellbeing|well-being
"Sleep duration","",hours of sleep|sleep length
"Morning/evening person (chronotype)","Chronotype (morning/evening person)",night owl|morning lark|circadian
"Nap during day","Daytime napping",nap|siesta
"Sleeplessness / insomnia","Insomnia",sleeplessness|trouble sleeping
"Snoring","",snore
"Daytime dozing / sleeping (narcolepsy)","Daytime sleepiness",dozing|narcolepsy|sleepy
"Frequency of tiredness / lethargy in last 2 weeks","Tiredness / lethargy",fatigue|tired|energy
"Overall health rating","Self-rated health",general health|health rating
"Non-cancer illness code, self-reported: migraine","Migraine",headache
"Non-cancer illness code, self-reported: osteoarthritis","Osteoarthritis",arthritis|joint pain|OA
"Back pain for 3+ months","Chronic back pain",back ache|lower back pain
"Headaches for 3+ months","Chronic headaches",headache
"Wears glasses or contact lenses","Wears glasses",glasses|spectacles|contact lenses|eyesight
"Hearing difficulty/problems: Yes","Hearing difficulty",deafness|hearing loss
"Fractured/broken bones in last 5 years","Broken bones",fracture|broken bone
"Age at menopause (last menstrual period)","Age at menopause",menopause
"Long-standing illness, disability or infirmity","Long-standing illness",chronic illness|disability
"Reason for glasses/contact lenses: For short-sightedness, i.e. only or mainly for distance viewing such as driving, cinema etc (called \'myopia\')","Short-sightedness (myopia)",myopia|nearsighted|short sighted
"Forced expiratory volume in 1-second (FEV1)","FEV1 (forced expiratory volume)",lung function|breathing|spirometry
"Forced vital capacity (FVC)","FVC (forced vital capacity)",lung capacity|lung function|spirometry
"Peak expiratory flow (PEF)","Peak expiratory flow",peak flow|PEF|lung function
"Wheeze or whistling in the chest in last year","Wheeze",wheezing|whistling chest
"Shortness of breath walking on level ground","Shortness of breath",breathless|dyspnoea|dyspnea
"COPD differential diagnosis","COPD",chronic obstructive pulmonary disease|emphysema
"Non-cancer illness code, self-reported: asthma","Asthma",wheezing illness|inhaler
"Blood clot, DVT, bronchitis, emphysema, asthma, rhinitis, eczema, allergy diagnosed by doctor: Hayfever, allergic rhinitis or eczema","Hay fever, rhinitis or eczema",hayfever|allergy|allergic rhinitis|eczema|atopy
"Non-cancer illness code, self-reported: hypothyroidism/myxoedema","Underactive thyroid (hypothyroidism)",thyroid|hypothyroidism|myxoedema
"Non-cancer illness code, self-reported: hypertension","Hypertension",high blood pressure|blood pressure
"Pulse rate, automated reading","Pulse rate",heart rate|pulse
"Diastolic blood pressure, automated reading","Diastolic blood pressure",DBP|blood pressure
"Systolic blood pressure, automated reading","Systolic blood pressure",SBP|blood pressure
"Ischaemic heart disease, wide definition","Ischaemic heart disease",coronary artery disease|CAD|CHD|ischemic heart disease
"Non-cancer illness code, self-reported: heart attack/myocardial infarction","Heart attack",myocardial infarction|MI
"Diagnoses - main ICD10: I48 Atrial fibrillation and flutter","Atrial fibrillation",AF|afib|irregular heartbeat|arrhythmia
"Diagnoses - main ICD10: I20 Angina pectoris","Angina",chest pain|angina pectoris
"Diabetes diagnosed by doctor","Diabetes",type 2 diabetes|T2D|blood sugar
"Treatment/medication code: simvastatin","Takes a statin (simvastatin)",statin|simvastatin|cholesterol medication
"Cholesterol (mmol/L)","Total cholesterol",cholesterol|lipids
"Triglycerides (mmol/L)","Triglycerides",TG|blood fats|lipids
"Glycated haemoglobin (mmol/mol)","HbA1c (glycated haemoglobin)",HbA1c|blood sugar|glucose|diabetes
"Urate (umol/L)","Urate (uric acid)",uric acid|gout
"LDL direct (mmol/L)","LDL cholesterol",bad cholesterol|LDL|lipids
"Vitamin D (nmol/L)","Vitamin D level",vitamin D|sunshine vitamin
"C-reactive protein (mg/L)","C-reactive protein (CRP)",CRP|inflammation
"White blood cell (leukocyte) count","White blood cell count",WBC|leukocytes|white cells
"Red blood cell (erythrocyte) count","Red blood cell count",RBC|erythrocytes|red cells
"Haemoglobin concentration","Haemoglobin",hemoglobin|Hb|anaemia|anemia
"Platelet count","",platelets|thrombocytes|clotting
"Lymphocyte count","",lymphocytes|white cells
"Standing height","Height",tall|stature|standing height
"Body mass index (BMI)","Body mass index (BMI)",BMI|obesity|overweight
"Weight","Body weight",weight|mass
"Body fat percentage","",body fat|adiposity|fat
"Waist circumference","",waist|belly|waistline
"Hip circumference","",hips
"Birth weight","",baby weight|weight at birth
"Heel bone mineral density (BMD)","Bone mineral density",BMD|bone density|osteoporosis
"Hand grip strength (left)","Grip strength",strength|hand grip|muscle strength
"Comparative body size at age 10","Body size at age 10",childhood body size|childhood obesity
"Facial ageing","Facial ageing (looks older)",aging|ageing|looks old|wrinkles|skin
"Use of sun/uv protection","Sun protection use",sunscreen|sunblock|uv|sun cream
"Frequency of solarium/sunlamp use","Sunbed use",solarium|sunbed|tanning bed|sunlamp
"Coffee intake","",coffee|caffeine
"Tea intake","",tea|caffeine
"Alcohol intake frequency.","Alcohol intake frequency",drinking|alcohol|booze
"Ever smoked","",smoking|smoker|cigarettes|tobacco
"Smoking status: Current","Current smoker",smoking|smoker|cigarettes
"Fresh fruit intake","Fruit intake",fruit
"Processed meat intake","",bacon|sausages|ham|processed meat
"Cheese intake","",cheese|dairy
"Time spent watching television (TV)","TV watching",television|TV|screen time|sedentary
"Lifetime number of sexual partners","Number of sexual partners",sexual partners|promiscuity
"Age first had sexual intercourse","Age at first sex",first sex|sexual debut
"Usual walking pace","Walking pace",walking speed|fitness
"Ever taken cannabis","Cannabis use",marijuana|weed|cannabis
"Salt added to food","",salt|sodium
"Fluid intelligence score","Fluid intelligence",IQ|intelligence|reasoning|cognitive ability
"Age completed full time education","Age left education",educational attainment|years of schooling|education
"Qualifications: College or University degree","University degree",educational attainment|college|degree|education
"Average total household income before tax","Household income",income|wealth|salary|money
"Townsend deprivation index at recruitment","Neighbourhood deprivation",deprivation|poverty|Townsend
"Maximum digits remembered correctly","Digit span (memory)",memory|working memory|digit span
')

hit <- match(seed$ukb_description, cur$ukb_description)
if (anyNA(hit)) cat("not found (skipped):\n ", paste(seed$ukb_description[is.na(hit)], collapse = "\n  "), "\n")
for (k in which(!is.na(hit))) {
  i <- hit[k]
  set(cur, i, "familiar", "TRUE")
  set(cur, i, "answerable", "TRUE")
  if (nzchar(seed$display_name[k])) set(cur, i, "display_name", seed$display_name[k])
  if (!nzchar(cur$synonyms[i])) set(cur, i, "synonyms", seed$synonyms[k])
}
fwrite(cur, path)
cat("marked", sum(!is.na(hit)), "families familiar in", path, "\n")
