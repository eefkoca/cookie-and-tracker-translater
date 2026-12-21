# Real-website study results (2026-12-21, live: dataset 2026.12.2, score 1.1)

Sites measured: 28/30 (missing: N09, N17)

Detection (visit A, registrable-domain level): TP 1016, FP 1, FN 107 — precision 99.9 %, recall 90.5 %, F1 95.0 %
False-positive rate 0.6 %, false-negative rate 9.5 %, category agreement 96.3 %
Observer completeness: 867/867 Resource-Timing third-party domains also seen by the extension (100.0 %)
Site-type classifier: 14/28 correct
Score reliability (A vs B, n=28): same grade 82.1 %, median |Δ| 2.5, within 5 points 53.6 %
Score vs reference (manual labels): MAE 3.0, same grade 92.9 %

| ID | Site | Type (exp → got) | Grade A/B | Ref | 3rd-party domains | Trackers (truth) | TP | FP | FN |
|---|---|---|---|---|---|---|---|---|---|
| N01 | www.sabah.com.tr | news → general | D 42 / F 33 | D 42 | 110 | 89 | 81 | 0 | 8 |
| N02 | www.cumhuriyet.com.tr | news → general | F 19 / F 19 | F 19 | 62 | 47 | 45 | 0 | 2 |
| N03 | www.mynet.com | news → general | F 18 / F 18 | F 18 | 140 | 107 | 95 | 0 | 12 |
| N04 | www.ensonhaber.com | news → news | D 42 / D 49 | D 47 | 26 | 22 | 18 | 0 | 4 |
| N05 | www.donanimhaber.com | news → news | F 26 / F 27 | F 1 | 106 | 87 | 74 | 0 | 13 |
| N06 | www.sahibinden.com | shopping → general | F 12 / F 22 | F 14 | 25 | 20 | 18 | 0 | 2 |
| N07 | www.akakce.com | shopping → general | F 0 / F 19 | F 1 | 21 | 14 | 13 | 0 | 1 |
| N08 | www.teknosa.com | shopping → general | F 34 / F 36 | F 27 | 27 | 12 | 11 | 0 | 1 |
| N09 | https://www.boyner.com.tr/ | – | not measured | | | | | | |
| N10 | eksisozluk.com | general → general | F 26 / F 26 | F 33 | 29 | 23 | 18 | 1 | 5 |
| N11 | www.reuters.com | news → general | F 4 / D 50 | F 8 | 161 | 127 | 116 | 0 | 11 |
| N12 | www.washingtonpost.com | news → news | D 41 / D 44 | D 41 | 124 | 101 | 89 | 0 | 12 |
| N13 | www.foxnews.com | news → news | D 59 / D 41 | D 57 | 30 | 15 | 12 | 0 | 3 |
| N14 | www.forbes.com | news → general | F 1 / F 1 | F 2 | 90 | 72 | 69 | 0 | 3 |
| N15 | www.walmart.com | shopping → general | D 47 / F 33 | D 47 | 8 | 5 | 5 | 0 | 0 |
| N16 | www.etsy.com | shopping → general | F 31 / F 5 | D 40 | 21 | 15 | 13 | 0 | 2 |
| N17 | https://www.reddit.com/ | – | not measured | | | | | | |
| N18 | www.espn.com | general → general | D 41 / D 49 | D 42 | 67 | 55 | 53 | 0 | 2 |
| N19 | www.accuweather.com | general → general | C 63 / D 45 | C 63 | 10 | 6 | 6 | 0 | 0 |
| N20 | www.tripadvisor.com | general → general | F 13 / F 13 | F 17 | 50 | 44 | 41 | 0 | 3 |
| N21 | www.medicinenet.com | health → health | F 31 / F 38 | F 32 | 44 | 29 | 28 | 0 | 1 |
| N22 | www.verywellhealth.com | health → health | F 0 / F 0 | F 0 | 64 | 51 | 49 | 0 | 2 |
| N23 | my.clevelandclinic.org | health → health | D 46 / D 47 | D 48 | 14 | 10 | 9 | 0 | 1 |
| N24 | www.drugs.com | health → general | F 31 / D 51 | F 37 | 23 | 18 | 14 | 0 | 4 |
| N25 | www.memorial.com.tr | health → general | D 41 / D 47 | F 39 | 10 | 8 | 7 | 0 | 1 |
| N26 | www.ziraatbank.com.tr | finance → finance | A 99 / A 99 | A 99 | 1 | 0 | 0 | 0 | 0 |
| N27 | www.yapikredi.com.tr | finance → finance | A 100 / A 100 | A 100 | 0 | 0 | 0 | 0 | 0 |
| N28 | www.bankrate.com | finance → finance | F 21 / F 20 | F 23 | 20 | 14 | 11 | 0 | 3 |
| N29 | www.marketwatch.com | finance → shopping | F 1 / F 1 | F 4 | 99 | 74 | 71 | 0 | 3 |
| N30 | www.fool.com | finance → general | F 10 / F 10 | F 11 | 81 | 58 | 50 | 0 | 8 |