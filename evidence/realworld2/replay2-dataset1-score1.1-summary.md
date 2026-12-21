# Real-website study results (2026-12-21, replay: dataset 2026.12.1, score 1.1)

Sites measured: 28/30 (missing: N09, N17)

Detection (visit A, registrable-domain level): TP 682, FP 3, FN 441 — precision 99.6 %, recall 60.7 %, F1 75.4 %
False-positive rate 1.7 %, false-negative rate 39.3 %, category agreement 94.0 %
Observer completeness: 867/867 Resource-Timing third-party domains also seen by the extension (100.0 %)
Site-type classifier: 14/28 correct
Score reliability (A vs B, n=28): same grade 82.1 %, median |Δ| 3, within 5 points 57.1 %
Score vs reference (manual labels): MAE 4.2, same grade 92.9 %

| ID | Site | Type (exp → got) | Grade A/B | Ref | 3rd-party domains | Trackers (truth) | TP | FP | FN |
|---|---|---|---|---|---|---|---|---|---|
| N01 | www.sabah.com.tr | news → general | D 42 / F 34 | D 42 | 110 | 89 | 47 | 0 | 42 |
| N02 | www.cumhuriyet.com.tr | news → general | F 19 / F 19 | F 19 | 62 | 47 | 25 | 0 | 22 |
| N03 | www.mynet.com | news → general | F 19 / F 19 | F 18 | 140 | 107 | 54 | 0 | 53 |
| N04 | www.ensonhaber.com | news → news | D 42 / D 54 | D 47 | 26 | 22 | 11 | 0 | 11 |
| N05 | www.donanimhaber.com | news → news | F 26 / F 30 | F 1 | 106 | 87 | 48 | 0 | 39 |
| N06 | www.sahibinden.com | shopping → general | F 13 / F 21 | F 17 | 25 | 20 | 16 | 0 | 4 |
| N07 | www.akakce.com | shopping → general | F 0 / F 19 | F 4 | 21 | 14 | 10 | 0 | 4 |
| N08 | www.teknosa.com | shopping → general | F 33 / F 33 | F 30 | 27 | 12 | 8 | 1 | 4 |
| N09 | https://www.boyner.com.tr/ | – | not measured | | | | | | |
| N10 | eksisozluk.com | general → general | F 29 / F 29 | F 36 | 29 | 23 | 15 | 1 | 8 |
| N11 | www.reuters.com | news → general | F 29 / C 74 | F 8 | 161 | 127 | 69 | 0 | 58 |
| N12 | www.washingtonpost.com | news → news | D 41 / D 44 | D 41 | 124 | 101 | 56 | 0 | 45 |
| N13 | www.foxnews.com | news → news | D 59 / D 41 | D 57 | 30 | 15 | 8 | 0 | 7 |
| N14 | www.forbes.com | news → general | F 1 / F 1 | F 2 | 90 | 72 | 47 | 0 | 25 |
| N15 | www.walmart.com | shopping → general | D 47 / F 33 | D 47 | 8 | 5 | 4 | 0 | 1 |
| N16 | www.etsy.com | shopping → general | F 33 / F 8 | D 43 | 21 | 15 | 11 | 1 | 4 |
| N17 | https://www.reddit.com/ | – | not measured | | | | | | |
| N18 | www.espn.com | general → general | D 41 / D 51 | D 42 | 67 | 55 | 40 | 0 | 15 |
| N19 | www.accuweather.com | general → general | C 66 / D 42 | C 63 | 10 | 6 | 4 | 0 | 2 |
| N20 | www.tripadvisor.com | general → general | F 11 / F 11 | F 17 | 50 | 44 | 31 | 0 | 13 |
| N21 | www.medicinenet.com | health → health | F 31 / F 38 | F 32 | 44 | 29 | 23 | 0 | 6 |
| N22 | www.verywellhealth.com | health → health | F 0 / F 0 | F 0 | 64 | 51 | 35 | 0 | 16 |
| N23 | my.clevelandclinic.org | health → health | D 46 / D 49 | D 48 | 14 | 10 | 8 | 0 | 2 |
| N24 | www.drugs.com | health → general | F 30 / D 50 | F 37 | 23 | 18 | 12 | 0 | 6 |
| N25 | www.memorial.com.tr | health → general | D 46 / D 47 | F 39 | 10 | 8 | 6 | 0 | 2 |
| N26 | www.ziraatbank.com.tr | finance → finance | A 99 / A 99 | A 99 | 1 | 0 | 0 | 0 | 0 |
| N27 | www.yapikredi.com.tr | finance → finance | A 100 / A 100 | A 100 | 0 | 0 | 0 | 0 | 0 |
| N28 | www.bankrate.com | finance → finance | F 20 / F 20 | F 23 | 20 | 14 | 10 | 0 | 4 |
| N29 | www.marketwatch.com | finance → shopping | F 1 / F 1 | F 4 | 99 | 74 | 52 | 0 | 22 |
| N30 | www.fool.com | finance → general | F 10 / F 10 | F 11 | 81 | 58 | 32 | 0 | 26 |