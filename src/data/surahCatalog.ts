export interface SurahCatalogItem {
  id: string;
  surahNumber: number;
  surahName: string;
  surahArabic: string;
  revelationType: "Makkiyah" | "Madaniyah";
  ayahNumber: number;
  wordCount: number;
}

export const ALL_QURAN_SURAHS: SurahCatalogItem[] = [
  {
    "id": "surah-001",
    "surahNumber": 1,
    "surahName": "Al-Fatihah",
    "surahArabic": "سُورَةُ ٱلْفَاتِحَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 7,
    "wordCount": 29
  },
  {
    "id": "surah-002",
    "surahNumber": 2,
    "surahName": "Al-Baqarah",
    "surahArabic": "سُورَةُ البَقَرَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 286,
    "wordCount": 6116
  },
  {
    "id": "surah-003",
    "surahNumber": 3,
    "surahName": "Ali 'Imran",
    "surahArabic": "سُورَةُ آلِ عِمۡرَانَ",
    "revelationType": "Madaniyah",
    "ayahNumber": 200,
    "wordCount": 3481
  },
  {
    "id": "surah-004",
    "surahNumber": 4,
    "surahName": "An-Nisa'",
    "surahArabic": "سُورَةُ النِّسَاءِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 176,
    "wordCount": 3747
  },
  {
    "id": "surah-005",
    "surahNumber": 5,
    "surahName": "Al-Ma'idah",
    "surahArabic": "سُورَةُ المَائـِدَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 120,
    "wordCount": 2804
  },
  {
    "id": "surah-006",
    "surahNumber": 6,
    "surahName": "Al-An'am",
    "surahArabic": "سُورَةُ الأَنۡعَامِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 165,
    "wordCount": 3050
  },
  {
    "id": "surah-007",
    "surahNumber": 7,
    "surahName": "Al-A'raf",
    "surahArabic": "سُورَةُ الأَعۡرَافِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 206,
    "wordCount": 3320
  },
  {
    "id": "surah-008",
    "surahNumber": 8,
    "surahName": "Al-Anfal",
    "surahArabic": "سُورَةُ الأَنفَالِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 75,
    "wordCount": 1233
  },
  {
    "id": "surah-009",
    "surahNumber": 9,
    "surahName": "At-Taubah",
    "surahArabic": "سُورَةُ التَّوۡبَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 129,
    "wordCount": 2498
  },
  {
    "id": "surah-010",
    "surahNumber": 10,
    "surahName": "Yunus",
    "surahArabic": "سُورَةُ يُونُسَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 109,
    "wordCount": 1833
  },
  {
    "id": "surah-011",
    "surahNumber": 11,
    "surahName": "Hud",
    "surahArabic": "سُورَةُ هُودٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 123,
    "wordCount": 1917
  },
  {
    "id": "surah-012",
    "surahNumber": 12,
    "surahName": "Yusuf",
    "surahArabic": "سُورَةُ يُوسُفَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 111,
    "wordCount": 1777
  },
  {
    "id": "surah-013",
    "surahNumber": 13,
    "surahName": "Ar-Ra'd",
    "surahArabic": "سُورَةُ الرَّعۡدِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 43,
    "wordCount": 853
  },
  {
    "id": "surah-014",
    "surahNumber": 14,
    "surahName": "Ibrahim",
    "surahArabic": "سُورَةُ إِبۡرَاهِيمَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 52,
    "wordCount": 830
  },
  {
    "id": "surah-015",
    "surahNumber": 15,
    "surahName": "Al-Hijr",
    "surahArabic": "سُورَةُ الحِجۡرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 99,
    "wordCount": 655
  },
  {
    "id": "surah-016",
    "surahNumber": 16,
    "surahName": "An-Nahl",
    "surahArabic": "سُورَةُ النَّحۡلِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 128,
    "wordCount": 1844
  },
  {
    "id": "surah-017",
    "surahNumber": 17,
    "surahName": "Al-Isra'",
    "surahArabic": "سُورَةُ الإِسۡرَاءِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 111,
    "wordCount": 1556
  },
  {
    "id": "surah-018",
    "surahNumber": 18,
    "surahName": "Al-Kahf",
    "surahArabic": "سُورَةُ الكَهۡفِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 110,
    "wordCount": 1579
  },
  {
    "id": "surah-019",
    "surahNumber": 19,
    "surahName": "Maryam",
    "surahArabic": "سُورَةُ مَرۡيَمَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 98,
    "wordCount": 961
  },
  {
    "id": "surah-020",
    "surahNumber": 20,
    "surahName": "Taha",
    "surahArabic": "سُورَةُ طه",
    "revelationType": "Makkiyah",
    "ayahNumber": 135,
    "wordCount": 1335
  },
  {
    "id": "surah-021",
    "surahNumber": 21,
    "surahName": "Al-Anbiya'",
    "surahArabic": "سُورَةُ الأَنبِيَاءِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 112,
    "wordCount": 1169
  },
  {
    "id": "surah-022",
    "surahNumber": 22,
    "surahName": "Al-Hajj",
    "surahArabic": "سُورَةُ الحَجِّ",
    "revelationType": "Madaniyah",
    "ayahNumber": 78,
    "wordCount": 1274
  },
  {
    "id": "surah-023",
    "surahNumber": 23,
    "surahName": "Al-Mu'minun",
    "surahArabic": "سُورَةُ المُؤۡمِنُونَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 118,
    "wordCount": 1050
  },
  {
    "id": "surah-024",
    "surahNumber": 24,
    "surahName": "An-Nur",
    "surahArabic": "سُورَةُ النُّورِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 64,
    "wordCount": 1316
  },
  {
    "id": "surah-025",
    "surahNumber": 25,
    "surahName": "Al-Furqan",
    "surahArabic": "سُورَةُ الفُرۡقَانِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 77,
    "wordCount": 893
  },
  {
    "id": "surah-026",
    "surahNumber": 26,
    "surahName": "Asy-Syu'ara'",
    "surahArabic": "سُورَةُ الشُّعَرَاءِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 227,
    "wordCount": 1318
  },
  {
    "id": "surah-027",
    "surahNumber": 27,
    "surahName": "An-Naml",
    "surahArabic": "سُورَةُ النَّمۡلِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 93,
    "wordCount": 1151
  },
  {
    "id": "surah-028",
    "surahNumber": 28,
    "surahName": "Al-Qasas",
    "surahArabic": "سُورَةُ القَصَصِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 88,
    "wordCount": 1430
  },
  {
    "id": "surah-029",
    "surahNumber": 29,
    "surahName": "Al-'Ankabut",
    "surahArabic": "سُورَةُ العَنكَبُوتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 69,
    "wordCount": 976
  },
  {
    "id": "surah-030",
    "surahNumber": 30,
    "surahName": "Ar-Rum",
    "surahArabic": "سُورَةُ الرُّومِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 60,
    "wordCount": 817
  },
  {
    "id": "surah-031",
    "surahNumber": 31,
    "surahName": "Luqman",
    "surahArabic": "سُورَةُ لُقۡمَانَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 34,
    "wordCount": 546
  },
  {
    "id": "surah-032",
    "surahNumber": 32,
    "surahName": "As-Sajdah",
    "surahArabic": "سُورَةُ السَّجۡدَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 30,
    "wordCount": 372
  },
  {
    "id": "surah-033",
    "surahNumber": 33,
    "surahName": "Al-Ahzab",
    "surahArabic": "سُورَةُ الأَحۡزَابِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 73,
    "wordCount": 1287
  },
  {
    "id": "surah-034",
    "surahNumber": 34,
    "surahName": "Saba'",
    "surahArabic": "سُورَةُ سَبَإٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 54,
    "wordCount": 883
  },
  {
    "id": "surah-035",
    "surahNumber": 35,
    "surahName": "Fatir",
    "surahArabic": "سُورَةُ فَاطِرٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 45,
    "wordCount": 775
  },
  {
    "id": "surah-036",
    "surahNumber": 36,
    "surahName": "Yasin",
    "surahArabic": "سُورَةُ يسٓ",
    "revelationType": "Makkiyah",
    "ayahNumber": 83,
    "wordCount": 725
  },
  {
    "id": "surah-037",
    "surahNumber": 37,
    "surahName": "As-Saffat",
    "surahArabic": "سُورَةُ الصَّافَّاتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 182,
    "wordCount": 861
  },
  {
    "id": "surah-038",
    "surahNumber": 38,
    "surahName": "Sad",
    "surahArabic": "سُورَةُ صٓ",
    "revelationType": "Makkiyah",
    "ayahNumber": 88,
    "wordCount": 733
  },
  {
    "id": "surah-039",
    "surahNumber": 39,
    "surahName": "Az-Zumar",
    "surahArabic": "سُورَةُ الزُّمَرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 75,
    "wordCount": 1172
  },
  {
    "id": "surah-040",
    "surahNumber": 40,
    "surahName": "Ghafir",
    "surahArabic": "سُورَةُ غَافِرٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 85,
    "wordCount": 1219
  },
  {
    "id": "surah-041",
    "surahNumber": 41,
    "surahName": "Fussilat",
    "surahArabic": "سُورَةُ فُصِّلَتۡ",
    "revelationType": "Makkiyah",
    "ayahNumber": 54,
    "wordCount": 794
  },
  {
    "id": "surah-042",
    "surahNumber": 42,
    "surahName": "Asy-Syura",
    "surahArabic": "سُورَةُ الشُّورَىٰ",
    "revelationType": "Makkiyah",
    "ayahNumber": 53,
    "wordCount": 860
  },
  {
    "id": "surah-043",
    "surahNumber": 43,
    "surahName": "Az-Zukhruf",
    "surahArabic": "سُورَةُ الزُّخۡرُفِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 89,
    "wordCount": 830
  },
  {
    "id": "surah-044",
    "surahNumber": 44,
    "surahName": "Ad-Dukhan",
    "surahArabic": "سُورَةُ الدُّخَانِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 59,
    "wordCount": 346
  },
  {
    "id": "surah-045",
    "surahNumber": 45,
    "surahName": "Al-Jasiyah",
    "surahArabic": "سُورَةُ الجَاثِيَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 37,
    "wordCount": 488
  },
  {
    "id": "surah-046",
    "surahNumber": 46,
    "surahName": "Al-Ahqaf",
    "surahArabic": "سُورَةُ الأَحۡقَافِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 35,
    "wordCount": 643
  },
  {
    "id": "surah-047",
    "surahNumber": 47,
    "surahName": "Muhammad",
    "surahArabic": "سُورَةُ مُحَمَّدٍ",
    "revelationType": "Madaniyah",
    "ayahNumber": 38,
    "wordCount": 539
  },
  {
    "id": "surah-048",
    "surahNumber": 48,
    "surahName": "Al-Fath",
    "surahArabic": "سُورَةُ الفَتۡحِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 29,
    "wordCount": 560
  },
  {
    "id": "surah-049",
    "surahNumber": 49,
    "surahName": "Al-Hujurat",
    "surahArabic": "سُورَةُ الحُجُرَاتِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 18,
    "wordCount": 347
  },
  {
    "id": "surah-050",
    "surahNumber": 50,
    "surahName": "Qaf",
    "surahArabic": "سُورَةُ قٓ",
    "revelationType": "Makkiyah",
    "ayahNumber": 45,
    "wordCount": 373
  },
  {
    "id": "surah-051",
    "surahNumber": 51,
    "surahName": "Az-Zariyat",
    "surahArabic": "سُورَةُ الذَّارِيَاتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 60,
    "wordCount": 360
  },
  {
    "id": "surah-052",
    "surahNumber": 52,
    "surahName": "At-Tur",
    "surahArabic": "سُورَةُ الطُّورِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 49,
    "wordCount": 312
  },
  {
    "id": "surah-053",
    "surahNumber": 53,
    "surahName": "An-Najm",
    "surahArabic": "سُورَةُ النَّجۡمِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 62,
    "wordCount": 360
  },
  {
    "id": "surah-054",
    "surahNumber": 54,
    "surahName": "Al-Qamar",
    "surahArabic": "سُورَةُ القَمَرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 55,
    "wordCount": 342
  },
  {
    "id": "surah-055",
    "surahNumber": 55,
    "surahName": "Ar-Rahman",
    "surahArabic": "سُورَةُ الرَّحۡمَٰن",
    "revelationType": "Madaniyah",
    "ayahNumber": 78,
    "wordCount": 351
  },
  {
    "id": "surah-056",
    "surahNumber": 56,
    "surahName": "Al-Waqi'ah",
    "surahArabic": "سُورَةُ الوَاقِعَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 96,
    "wordCount": 379
  },
  {
    "id": "surah-057",
    "surahNumber": 57,
    "surahName": "Al-Hadid",
    "surahArabic": "سُورَةُ الحَدِيدِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 29,
    "wordCount": 574
  },
  {
    "id": "surah-058",
    "surahNumber": 58,
    "surahName": "Al-Mujadilah",
    "surahArabic": "سُورَةُ المُجَادلَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 22,
    "wordCount": 472
  },
  {
    "id": "surah-059",
    "surahNumber": 59,
    "surahName": "Al-Hasyr",
    "surahArabic": "سُورَةُ الحَشۡرِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 24,
    "wordCount": 445
  },
  {
    "id": "surah-060",
    "surahNumber": 60,
    "surahName": "Al-Mumtahanah",
    "surahArabic": "سُورَةُ المُمۡتَحنَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 13,
    "wordCount": 348
  },
  {
    "id": "surah-061",
    "surahNumber": 61,
    "surahName": "As-Saff",
    "surahArabic": "سُورَةُ الصَّفِّ",
    "revelationType": "Madaniyah",
    "ayahNumber": 14,
    "wordCount": 221
  },
  {
    "id": "surah-062",
    "surahNumber": 62,
    "surahName": "Al-Jumu'ah",
    "surahArabic": "سُورَةُ الجُمُعَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 11,
    "wordCount": 175
  },
  {
    "id": "surah-063",
    "surahNumber": 63,
    "surahName": "Al-Munafiqun",
    "surahArabic": "سُورَةُ المُنَافِقُونَ",
    "revelationType": "Madaniyah",
    "ayahNumber": 11,
    "wordCount": 180
  },
  {
    "id": "surah-064",
    "surahNumber": 64,
    "surahName": "At-Tagabun",
    "surahArabic": "سُورَةُ التَّغَابُنِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 18,
    "wordCount": 241
  },
  {
    "id": "surah-065",
    "surahNumber": 65,
    "surahName": "At-Talaq",
    "surahArabic": "سُورَةُ الطَّلَاقِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 12,
    "wordCount": 287
  },
  {
    "id": "surah-066",
    "surahNumber": 66,
    "surahName": "At-Tahrim",
    "surahArabic": "سُورَةُ التَّحۡرِيمِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 12,
    "wordCount": 249
  },
  {
    "id": "surah-067",
    "surahNumber": 67,
    "surahName": "Al-Mulk",
    "surahArabic": "سُورَةُ المُلۡكِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 30,
    "wordCount": 333
  },
  {
    "id": "surah-068",
    "surahNumber": 68,
    "surahName": "Al-Qalam",
    "surahArabic": "سُورَةُ القَلَمِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 52,
    "wordCount": 300
  },
  {
    "id": "surah-069",
    "surahNumber": 69,
    "surahName": "Al-Haqqah",
    "surahArabic": "سُورَةُ الحَاقَّةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 52,
    "wordCount": 258
  },
  {
    "id": "surah-070",
    "surahNumber": 70,
    "surahName": "Al-Ma'arij",
    "surahArabic": "سُورَةُ المَعَارِجِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 44,
    "wordCount": 217
  },
  {
    "id": "surah-071",
    "surahNumber": 71,
    "surahName": "Nuh",
    "surahArabic": "سُورَةُ نُوحٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 28,
    "wordCount": 226
  },
  {
    "id": "surah-072",
    "surahNumber": 72,
    "surahName": "Al-Jinn",
    "surahArabic": "سُورَةُ الجِنِّ",
    "revelationType": "Makkiyah",
    "ayahNumber": 28,
    "wordCount": 285
  },
  {
    "id": "surah-073",
    "surahNumber": 73,
    "surahName": "Al-Muzzammil",
    "surahArabic": "سُورَةُ المُزَّمِّلِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 20,
    "wordCount": 199
  },
  {
    "id": "surah-074",
    "surahNumber": 74,
    "surahName": "Al-Muddassir",
    "surahArabic": "سُورَةُ المُدَّثِّرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 56,
    "wordCount": 255
  },
  {
    "id": "surah-075",
    "surahNumber": 75,
    "surahName": "Al-Qiyamah",
    "surahArabic": "سُورَةُ القِيَامَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 40,
    "wordCount": 164
  },
  {
    "id": "surah-076",
    "surahNumber": 76,
    "surahName": "Al-Insan",
    "surahArabic": "سُورَةُ الإِنسَانِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 31,
    "wordCount": 243
  },
  {
    "id": "surah-077",
    "surahNumber": 77,
    "surahName": "Al-Mursalat",
    "surahArabic": "سُورَةُ المُرۡسَلَاتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 50,
    "wordCount": 181
  },
  {
    "id": "surah-78",
    "surahNumber": 78,
    "surahName": "An-Naba'",
    "surahArabic": "سُورَةُ النَّبَإِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 40,
    "wordCount": 173
  },
  {
    "id": "surah-79",
    "surahNumber": 79,
    "surahName": "An-Nazi'at",
    "surahArabic": "سُورَةُ النَّازِعَاتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 46,
    "wordCount": 179
  },
  {
    "id": "surah-80",
    "surahNumber": 80,
    "surahName": "'Abasa",
    "surahArabic": "سُورَةُ عَبَسَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 42,
    "wordCount": 133
  },
  {
    "id": "surah-81",
    "surahNumber": 81,
    "surahName": "At-Takwir",
    "surahArabic": "سُورَةُ التَّكۡوِيرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 29,
    "wordCount": 104
  },
  {
    "id": "surah-82",
    "surahNumber": 82,
    "surahName": "Al-Infitar",
    "surahArabic": "سُورَةُ الانفِطَارِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 19,
    "wordCount": 80
  },
  {
    "id": "surah-83",
    "surahNumber": 83,
    "surahName": "Al-Mutaffifin",
    "surahArabic": "سُورَةُ المُطَفِّفِينَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 36,
    "wordCount": 169
  },
  {
    "id": "surah-84",
    "surahNumber": 84,
    "surahName": "Al-Insyiqaq",
    "surahArabic": "سُورَةُ الانشِقَاقِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 25,
    "wordCount": 107
  },
  {
    "id": "surah-85",
    "surahNumber": 85,
    "surahName": "Al-Buruj",
    "surahArabic": "سُورَةُ البُرُوجِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 22,
    "wordCount": 109
  },
  {
    "id": "surah-86",
    "surahNumber": 86,
    "surahName": "At-Tariq",
    "surahArabic": "سُورَةُ الطَّارِقِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 17,
    "wordCount": 61
  },
  {
    "id": "surah-87",
    "surahNumber": 87,
    "surahName": "Al-A'la",
    "surahArabic": "سُورَةُ الأَعۡلَىٰ",
    "revelationType": "Makkiyah",
    "ayahNumber": 19,
    "wordCount": 72
  },
  {
    "id": "surah-88",
    "surahNumber": 88,
    "surahName": "Al-Gasyiyah",
    "surahArabic": "سُورَةُ الغَاشِيَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 26,
    "wordCount": 92
  },
  {
    "id": "surah-89",
    "surahNumber": 89,
    "surahName": "Al-Fajr",
    "surahArabic": "سُورَةُ الفَجۡرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 30,
    "wordCount": 137
  },
  {
    "id": "surah-90",
    "surahNumber": 90,
    "surahName": "Al-Balad",
    "surahArabic": "سُورَةُ البَلَدِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 20,
    "wordCount": 82
  },
  {
    "id": "surah-91",
    "surahNumber": 91,
    "surahName": "Asy-Syams",
    "surahArabic": "سُورَةُ الشَّمۡسِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 15,
    "wordCount": 54
  },
  {
    "id": "surah-92",
    "surahNumber": 92,
    "surahName": "Al-Lail",
    "surahArabic": "سُورَةُ اللَّيۡلِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 21,
    "wordCount": 71
  },
  {
    "id": "surah-93",
    "surahNumber": 93,
    "surahName": "Ad-Duha",
    "surahArabic": "سُورَةُ الضُّحَىٰ",
    "revelationType": "Makkiyah",
    "ayahNumber": 11,
    "wordCount": 40
  },
  {
    "id": "surah-94",
    "surahNumber": 94,
    "surahName": "Al-Insyirah",
    "surahArabic": "سُورَةُ الشَّرۡحِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 8,
    "wordCount": 27
  },
  {
    "id": "surah-95",
    "surahNumber": 95,
    "surahName": "At-Tin",
    "surahArabic": "سُورَةُ التِّينِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 8,
    "wordCount": 38
  },
  {
    "id": "surah-96",
    "surahNumber": 96,
    "surahName": "Al-'Alaq",
    "surahArabic": "سُورَةُ العَلَقِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 19,
    "wordCount": 72
  },
  {
    "id": "surah-97",
    "surahNumber": 97,
    "surahName": "Al-Qadr",
    "surahArabic": "سُورَةُ القَدۡرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 5,
    "wordCount": 34
  },
  {
    "id": "surah-98",
    "surahNumber": 98,
    "surahName": "Al-Bayyinah",
    "surahArabic": "سُورَةُ البَيِّنَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 8,
    "wordCount": 94
  },
  {
    "id": "surah-99",
    "surahNumber": 99,
    "surahName": "Az-Zalzalah",
    "surahArabic": "سُورَةُ الزَّلۡزَلَةِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 8,
    "wordCount": 36
  },
  {
    "id": "surah-100",
    "surahNumber": 100,
    "surahName": "Al-'Adiyat",
    "surahArabic": "سُورَةُ العَادِيَاتِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 11,
    "wordCount": 40
  },
  {
    "id": "surah-101",
    "surahNumber": 101,
    "surahName": "Al-Qari'ah",
    "surahArabic": "سُورَةُ القَارِعَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 11,
    "wordCount": 36
  },
  {
    "id": "surah-102",
    "surahNumber": 102,
    "surahName": "At-Takasur",
    "surahArabic": "سُورَةُ التَّكَاثُرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 8,
    "wordCount": 28
  },
  {
    "id": "surah-103",
    "surahNumber": 103,
    "surahName": "Al-'Asr",
    "surahArabic": "سُورَةُ العَصۡرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 3,
    "wordCount": 14
  },
  {
    "id": "surah-104",
    "surahNumber": 104,
    "surahName": "Al-Humazah",
    "surahArabic": "سُورَةُ الهُمَزَةِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 9,
    "wordCount": 33
  },
  {
    "id": "surah-105",
    "surahNumber": 105,
    "surahName": "Al-Fil",
    "surahArabic": "سُورَةُ الفِيلِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 5,
    "wordCount": 23
  },
  {
    "id": "surah-106",
    "surahNumber": 106,
    "surahName": "Quraisy",
    "surahArabic": "سُورَةُ قُرَيۡشٍ",
    "revelationType": "Makkiyah",
    "ayahNumber": 4,
    "wordCount": 17
  },
  {
    "id": "surah-107",
    "surahNumber": 107,
    "surahName": "Al-Ma'un",
    "surahArabic": "سُورَةُ المَاعُونِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 7,
    "wordCount": 25
  },
  {
    "id": "surah-108",
    "surahNumber": 108,
    "surahName": "Al-Kausar",
    "surahArabic": "سُورَةُ الكَوۡثَرِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 3,
    "wordCount": 10
  },
  {
    "id": "surah-109",
    "surahNumber": 109,
    "surahName": "Al-Kafirun",
    "surahArabic": "سُورَةُ الكَافِرُونَ",
    "revelationType": "Makkiyah",
    "ayahNumber": 6,
    "wordCount": 26
  },
  {
    "id": "surah-110",
    "surahNumber": 110,
    "surahName": "An-Nasr",
    "surahArabic": "سُورَةُ النَّصۡرِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 3,
    "wordCount": 19
  },
  {
    "id": "surah-111",
    "surahNumber": 111,
    "surahName": "Al-Lahab",
    "surahArabic": "سُورَةُ المَسَدِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 5,
    "wordCount": 23
  },
  {
    "id": "surah-112",
    "surahNumber": 112,
    "surahName": "Al-Ikhlas",
    "surahArabic": "سُورَةُ الإِخۡلَاصِ",
    "revelationType": "Makkiyah",
    "ayahNumber": 4,
    "wordCount": 15
  },
  {
    "id": "surah-113",
    "surahNumber": 113,
    "surahName": "Al-Falaq",
    "surahArabic": "سُورَةُ الفَلَقِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 5,
    "wordCount": 23
  },
  {
    "id": "surah-114",
    "surahNumber": 114,
    "surahName": "An-Nas",
    "surahArabic": "سُورَةُ النَّاسِ",
    "revelationType": "Madaniyah",
    "ayahNumber": 6,
    "wordCount": 20
  }
];
