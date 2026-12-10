import { buildIqroVolumeLessons, type CompactIqroPageSpec } from './iqroTypes';

const JILID_1_SPECS: readonly CompactIqroPageSpec[] = [
  {
    pageNumber: 1,
    title: 'Pengenalan Huruf Alif & Ba (أَ – بَ)',
    focusRule: 'Fathah Pendek (1 Harakat)',
    guideSummary:
      'Ucapkan langsung "a" dan "ba" dengan pendek, cepat, dan tegas. Jangan dipanjangkan.',
    lines: [
      [['أَ', 'a'], ['بَ', 'ba'], ['أَ', 'a'], ['بَ', 'ba']],
      [['بَ', 'ba'], ['أَ', 'a'], ['بَ', 'ba'], ['أَ', 'a']],
      [['أَ', 'a'], ['أَ', 'a'], ['بَ', 'ba'], ['بَ', 'ba']],
      [['بَ', 'ba'], ['بَ', 'ba'], ['أَ', 'a'], ['أَ', 'a']],
      [['أَ', 'a'], ['بَ', 'ba'], ['بَ', 'ba'], ['أَ', 'a']],
      [['بَ', 'ba'], ['أَ', 'a'], ['أَ', 'a'], ['بَ', 'ba']],
    ],
  },
  {
    pageNumber: 2,
    title: 'Latihan Kombinasi Alif & Ba',
    focusRule: 'Ketepatan Tempo 1 Ketukan',
    guideSummary:
      'Bedakan suara أَ dari tenggorokan dan بَ dari rapatan ringan kedua bibir secara pendek.',
    lines: [
      [['أَ', 'a'], ['بَ', 'ba'], ['بَ', 'ba'], ['أَ', 'a']],
      [['أَبَ', 'a-ba'], ['بَأَ', 'ba-a'], ['أَ', 'a'], ['بَ', 'ba']],
      [['بَ', 'ba'], ['أَبَ', 'a-ba'], ['أَ', 'a'], ['بَأَ', 'ba-a']],
      [['أَ', 'a'], ['بَ', 'ba'], ['أَ', 'a'], ['بَ', 'ba']],
      [['بَأَ', 'ba-a'], ['أَبَ', 'a-ba'], ['بَ', 'ba'], ['أَ', 'a']],
      [['أَ', 'a'], ['أَبَ', 'a-ba'], ['بَأَ', 'ba-a'], ['بَ', 'ba']],
    ],
  },
  {
    pageNumber: 3,
    title: 'Pengenalan Huruf Ta (تَ)',
    focusRule: 'Makhraj Ta (Ujung Lidah ke Pangkal Gigi Atas)',
    guideSummary:
      'Sentuhkan ujung lidah ke pangkal gigi seri atas saat membaca "ta" pendek, hindari desis berlebih.',
    lines: [
      [['تَ', 'ta'], ['تَ', 'ta'], ['بَ', 'ba'], ['تَ', 'ta']],
      [['أَ', 'a'], ['بَ', 'ba'], ['تَ', 'ta'], ['أَ', 'a']],
      [['تَ', 'ta'], ['بَ', 'ba'], ['أَ', 'a'], ['تَ', 'ta']],
      [['بَ', 'ba'], ['تَ', 'ta'], ['تَ', 'ta'], ['أَ', 'a']],
      [['أَتَ', 'a-ta'], ['تَ', 'ta'], ['بَ', 'ba'], ['أَبَ', 'a-ba']],
      [['أَ', 'a'], ['تَ', 'ta'], ['بَ', 'ba'], ['تَ', 'ta']],
    ],
  },
  {
    pageNumber: 4,
    title: 'Pengenalan Huruf Tsa (ثَ)',
    focusRule: 'Makhraj Tsa (Ujung Lidah di Ujung Gigi Atas)',
    guideSummary:
      'Keluarkan sedikit ujung lidah ke ujung gigi seri atas untuk bunyi "tsa" lembut (bukan "sa").',
    lines: [
      [['ثَ', 'tsa'], ['ثَ', 'tsa'], ['تَ', 'ta'], ['ثَ', 'tsa']],
      [['أَ', 'a'], ['بَ', 'ba'], ['تَ', 'ta'], ['ثَ', 'tsa']],
      [['ثَ', 'tsa'], ['تَ', 'ta'], ['بَ', 'ba'], ['أَ', 'a']],
      [['بَ', 'ba'], ['ثَ', 'tsa'], ['أَ', 'a'], ['تَ', 'ta']],
      [['تَ', 'ta'], ['ثَ', 'tsa'], ['ثَ', 'tsa'], ['بَ', 'ba']],
      [['أَثَ', 'a-tsa'], ['ثَ', 'tsa'], ['تَ', 'ta'], ['بَ', 'ba']],
    ],
  },
  {
    pageNumber: 5,
    title: 'Pemantapan Huruf أَ بَ تَ ثَ',
    focusRule: 'Perbedaan Titik & Makhraj Dasar',
    guideSummary:
      'Uji kelancaran membaca empat huruf pertama tanpa ragu atau memanjangkan bunyi akhir.',
    lines: [
      [['أَ', 'a'], ['بَ', 'ba'], ['تَ', 'ta'], ['ثَ', 'tsa']],
      [['بَ', 'ba'], ['ثَ', 'tsa'], ['أَ', 'a'], ['تَ', 'ta']],
      [['تَ', 'ta'], ['أَ', 'a'], ['ثَ', 'tsa'], ['بَ', 'ba']],
      [['ثَ', 'tsa'], ['تَ', 'ta'], ['بَ', 'ba'], ['أَ', 'a']],
      [['أَبَ', 'a-ba'], ['أَتَ', 'a-ta'], ['أَثَ', 'a-tsa'], ['بَ', 'ba']],
      [['تَ', 'ta'], ['ثَ', 'tsa'], ['بَ', 'ba'], ['أَ', 'a']],
    ],
  },
  {
    pageNumber: 6,
    title: 'Pengenalan Huruf Jim (جَ)',
    focusRule: 'Makhraj Jim (Tengah Lidah Kuat)',
    guideSummary:
      'Tempelkan tengah lidah ke langit-langit atas dengan mantap sehingga bunyi "ja" terdengar tegas.',
    lines: [
      [['جَ', 'ja'], ['جَ', 'ja'], ['بَ', 'ba'], ['جَ', 'ja']],
      [['تَ', 'ta'], ['جَ', 'ja'], ['ثَ', 'tsa'], ['جَ', 'ja']],
      [['أَ', 'a'], ['جَ', 'ja'], ['بَ', 'ba'], ['تَ', 'ta']],
      [['ثَ', 'tsa'], ['جَ', 'ja'], ['أَ', 'a'], ['بَ', 'ba']],
      [['جَ', 'ja'], ['تَ', 'ta'], ['ثَ', 'tsa'], ['أَ', 'a']],
      [['أَجَ', 'a-ja'], ['جَ', 'ja'], ['ثَ', 'tsa'], ['تَ', 'ta']],
    ],
  },
  {
    pageNumber: 7,
    title: 'Pengenalan Huruf Ha (حَ)',
    focusRule: 'Ha Bersih dari Tenggorokan Tengah',
    guideSummary:
      'Alirkan napas bersih dari tengah tenggorokan ("ha" kecil), tanpa suara serak atau garukan.',
    lines: [
      [['حَ', 'ha'], ['حَ', 'ha'], ['جَ', 'ja'], ['حَ', 'ha']],
      [['أَ', 'a'], ['جَ', 'ja'], ['حَ', 'ha'], ['تَ', 'ta']],
      [['ثَ', 'tsa'], ['حَ', 'ha'], ['بَ', 'ba'], ['جَ', 'ja']],
      [['حَ', 'ha'], ['تَ', 'ta'], ['جَ', 'ja'], ['أَ', 'a']],
      [['جَ', 'ja'], ['حَ', 'ha'], ['ثَ', 'tsa'], ['بَ', 'ba']],
      [['أَحَ', 'a-ha'], ['حَ', 'ha'], ['جَ', 'ja'], ['تَ', 'ta']],
    ],
  },
  {
    pageNumber: 8,
    title: 'Pengenalan Huruf Kha (خَ)',
    focusRule: 'Kha Tebal dari Tenggorokan Atas',
    guideSummary:
      'Bunyi "kha" tebal sedikit berdesir di pangkal tenggorokan atas. Bedakan jelas dari حَ.',
    lines: [
      [['خَ', 'kha'], ['خَ', 'kha'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['جَ', 'ja'], ['حَ', 'ha'], ['خَ', 'kha'], ['جَ', 'ja']],
      [['خَ', 'kha'], ['ثَ', 'tsa'], ['حَ', 'ha'], ['تَ', 'ta']],
      [['بَ', 'ba'], ['خَ', 'kha'], ['أَ', 'a'], ['جَ', 'ja']],
      [['حَ', 'ha'], ['خَ', 'kha'], ['تَ', 'ta'], ['ثَ', 'tsa']],
      [['أَخَ', 'a-kha'], ['جَ', 'ja'], ['حَ', 'ha'], ['خَ', 'kha']],
    ],
  },
  {
    pageNumber: 9,
    title: 'Latihan Intensif جَ حَ خَ & أَ – خَ',
    focusRule: 'Ketepatan Huruf Bertitik Bawah, Polos & Atas',
    guideSummary:
      'Fokus pada perbedaan posisi titik pada جَ (tengah), حَ (tanpa titik), dan خَ (di atas).',
    lines: [
      [['جَ', 'ja'], ['حَ', 'ha'], ['خَ', 'kha'], ['أَ', 'a']],
      [['خَ', 'kha'], ['جَ', 'ja'], ['حَ', 'ha'], ['بَ', 'ba']],
      [['حَ', 'ha'], ['خَ', 'kha'], ['جَ', 'ja'], ['ثَ', 'tsa']],
      [['تَ', 'ta'], ['جَ', 'ja'], ['خَ', 'kha'], ['حَ', 'ha']],
      [['أَجَ', 'a-ja'], ['أَحَ', 'a-ha'], ['أَخَ', 'a-kha'], ['تَ', 'ta']],
      [['ثَ', 'tsa'], ['بَ', 'ba'], ['حَ', 'ha'], ['خَ', 'kha']],
    ],
  },
  {
    pageNumber: 10,
    title: 'Pengenalan Huruf Dal (دَ)',
    focusRule: 'Makhraj Dal (Ujung Lidah Jelas)',
    guideSummary:
      'Sentuhkan ujung lidah pada pangkal gigi seri atas seperti تَ namun bersuara mantap: "da".',
    lines: [
      [['دَ', 'da'], ['دَ', 'da'], ['أَ', 'a'], ['دَ', 'da']],
      [['جَ', 'ja'], ['دَ', 'da'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['دَ', 'da'], ['تَ', 'ta'], ['بَ', 'ba'], ['ثَ', 'tsa']],
      [['خَ', 'kha'], ['دَ', 'da'], ['حَ', 'ha'], ['أَ', 'a']],
      [['دَأَ', 'da-a'], ['دَبَ', 'da-ba'], ['أَدَ', 'a-da'], ['دَتَ', 'da-ta']],
      [['دَ', 'da'], ['ثَ', 'tsa'], ['جَ', 'ja'], ['حَ', 'ha']],
    ],
  },
  {
    pageNumber: 11,
    title: 'Pengenalan Huruf Dzal (ذَ)',
    focusRule: 'Makhraj Dzal (Ujung Lidah Lembut)',
    guideSummary:
      'Keluarkan ujung lidah ke ujung gigi seri atas untuk bunyi "dza" lembut (jangan berdesis "za").',
    lines: [
      [['ذَ', 'dza'], ['ذَ', 'dza'], ['دَ', 'da'], ['ذَ', 'dza']],
      [['دَ', 'da'], ['ذَ', 'dza'], ['ثَ', 'tsa'], ['تَ', 'ta']],
      [['جَ', 'ja'], ['ذَ', 'dza'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['ذَ', 'dza'], ['بَ', 'ba'], ['أَ', 'a'], ['دَ', 'da']],
      [['ذَأَ', 'dza-a'], ['دَثَ', 'da-tsa'], ['ذَخَ', 'dza-kha'], ['دَجَ', 'da-ja']],
      [['ثَ', 'tsa'], ['ذَ', 'dza'], ['دَ', 'da'], ['خَ', 'kha']],
    ],
  },
  {
    pageNumber: 12,
    title: 'Pengenalan Huruf Ra (رَ)',
    focusRule: 'Ra Tafkhim (Tebal & Getar Halus)',
    guideSummary:
      'Ucapkan "ra" tebal dengan mengangkat punggung lidah sedikit dan satu getaran halus.',
    lines: [
      [['رَ', 'ra'], ['رَ', 'ra'], ['دَ', 'da'], ['رَ', 'ra']],
      [['رَ', 'ra'], ['ذَ', 'dza'], ['دَ', 'da'], ['خَ', 'kha']],
      [['أَ', 'a'], ['رَ', 'ra'], ['بَ', 'ba'], ['جَ', 'ja']],
      [['حَ', 'ha'], ['رَ', 'ra'], ['تَ', 'ta'], ['ثَ', 'tsa']],
      [['دَرَ', 'da-ra'], ['ذَرَ', 'dza-ra'], ['رَدَ', 'ra-da'], ['أَرَ', 'a-ra']],
      [['رَ', 'ra'], ['خَ', 'kha'], ['دَ', 'da'], ['ذَ', 'dza']],
    ],
  },
  {
    pageNumber: 13,
    title: 'Pengenalan Huruf Zay (زَ)',
    focusRule: 'Zay Berdesis Tajam (Safir)',
    guideSummary:
      'Ucapkan "za" dengan desisan tajam di ujung lidah dekat gigi seri bawah (bedakan dari ذَ).',
    lines: [
      [['زَ', 'za'], ['زَ', 'za'], ['رَ', 'ra'], ['زَ', 'za']],
      [['رَ', 'ra'], ['زَ', 'za'], ['ذَ', 'dza'], ['دَ', 'da']],
      [['زَ', 'za'], ['ثَ', 'tsa'], ['خَ', 'kha'], ['جَ', 'ja']],
      [['حَ', 'ha'], ['زَ', 'za'], ['تَ', 'ta'], ['بَ', 'ba']],
      [['زَرَ', 'za-ra'], ['رَزَ', 'ra-za'], ['دَزَ', 'da-za'], ['ذَزَ', 'dza-za']],
      [['زَأَ', 'za-a'], ['أَزَ', 'a-za'], ['رَ', 'ra'], ['زَ', 'za']],
    ],
  },
  {
    pageNumber: 14,
    title: 'Pemantapan Huruf دَ ذَ رَ زَ',
    focusRule: 'Ketelitian Bentuk Melengkung & Titik',
    guideSummary:
      'Latih kelancaran empat huruf yang tidak bersambung ke kiri: دَ, ذَ, رَ, زَ secara acak.',
    lines: [
      [['دَ', 'da'], ['ذَ', 'dza'], ['رَ', 'ra'], ['زَ', 'za']],
      [['ذَ', 'dza'], ['زَ', 'za'], ['دَ', 'da'], ['رَ', 'ra']],
      [['رَ', 'ra'], ['دَ', 'da'], ['زَ', 'za'], ['ذَ', 'dza']],
      [['زَ', 'za'], ['رَ', 'ra'], ['ذَ', 'dza'], ['دَ', 'da']],
      [['دَرَزَ', 'da-ra-za'], ['ذَرَأَ', 'dza-ra-a'], ['رَدَ', 'ra-da'], ['زَأَرَ', 'za-a-ra']],
      [['خَ', 'kha'], ['حَ', 'ha'], ['جَ', 'ja'], ['ذَ', 'dza']],
    ],
  },
  {
    pageNumber: 15,
    title: 'Pengenalan Huruf Sin (سَ)',
    focusRule: 'Sin Berdesis Tipis',
    guideSummary:
      'Desis "sa" tipis dan bersih (bedakan dari ثَ yang ujung lidahnya menyentuh ujung gigi).',
    lines: [
      [['سَ', 'sa'], ['سَ', 'sa'], ['زَ', 'za'], ['سَ', 'sa']],
      [['سَ', 'sa'], ['ثَ', 'tsa'], ['زَ', 'za'], ['ذَ', 'dza']],
      [['جَ', 'ja'], ['سَ', 'sa'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['دَ', 'da'], ['سَ', 'sa'], ['رَ', 'ra'], ['تَ', 'ta']],
      [['دَسَ', 'da-sa'], ['رَسَ', 'ra-sa'], ['زَسَ', 'za-sa'], ['أَسَ', 'a-sa']],
      [['سَ', 'sa'], ['بَ', 'ba'], ['تَ', 'ta'], ['ثَ', 'tsa']],
    ],
  },
  {
    pageNumber: 16,
    title: 'Pengenalan Huruf Syin (شَ)',
    focusRule: 'Syin Tafasysyi (Udara Menyebar)',
    guideSummary:
      'Sebarkan embusan angin di tengah langit-langit mulut saat mengucapkan "sya" pendek.',
    lines: [
      [['شَ', 'sya'], ['شَ', 'sya'], ['سَ', 'sa'], ['شَ', 'sya']],
      [['سَ', 'sa'], ['شَ', 'sya'], ['ثَ', 'tsa'], ['زَ', 'za']],
      [['شَ', 'sya'], ['جَ', 'ja'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['دَ', 'da'], ['ذَ', 'dza'], ['شَ', 'sya'], ['رَ', 'ra']],
      [['رَشَ', 'ra-sya'], ['دَشَ', 'da-sya'], ['ذَشَ', 'dza-sya'], ['أَشَ', 'a-sya']],
      [['شَ', 'sya'], ['سَ', 'sa'], ['ثَ', 'tsa'], ['تَ', 'ta']],
    ],
  },
  {
    pageNumber: 17,
    title: 'Pengenalan Huruf Shad (صَ)',
    focusRule: 'Shad Tebal (Isti’la & Ithbaq)',
    guideSummary:
      'Angkat pangkal lidah ke atas agar suara "sha" terdengar bulat, padat, dan tebal.',
    lines: [
      [['صَ', 'sha'], ['صَ', 'sha'], ['سَ', 'sa'], ['صَ', 'sha']],
      [['صَ', 'sha'], ['شَ', 'sya'], ['سَ', 'sa'], ['زَ', 'za']],
      [['صَ', 'sha'], ['جَ', 'ja'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['دَ', 'da'], ['رَ', 'ra'], ['صَ', 'sha'], ['ثَ', 'tsa']],
      [['أَصَ', 'a-sha'], ['دَصَ', 'da-sha'], ['رَصَ', 'ra-sha'], ['زَصَ', 'za-sha']],
      [['صَ', 'sha'], ['شَ', 'sya'], ['سَ', 'sa'], ['خَ', 'kha']],
    ],
  },
  {
    pageNumber: 18,
    title: 'Pengenalan Huruf Dhad (ضَ)',
    focusRule: 'Dhad Tebal (Sisi Lidah ke Geraham Atas)',
    guideSummary:
      'Tekankan sisi kanan/kiri lidah ke gigi geraham atas dengan suara tebal: "dha".',
    lines: [
      [['ضَ', 'dha'], ['ضَ', 'dha'], ['صَ', 'sha'], ['ضَ', 'dha']],
      [['صَ', 'sha'], ['ضَ', 'dha'], ['دَ', 'da'], ['ذَ', 'dza']],
      [['ضَ', 'dha'], ['شَ', 'sya'], ['سَ', 'sa'], ['زَ', 'za']],
      [['جَ', 'ja'], ['ضَ', 'dha'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['أَضَ', 'a-dha'], ['رَضَ', 'ra-dha'], ['دَضَ', 'da-dha'], ['ذَضَ', 'dza-dha']],
      [['ضَ', 'dha'], ['صَ', 'sha'], ['دَ', 'da'], ['رَ', 'ra']],
    ],
  },
  {
    pageNumber: 19,
    title: 'Pemantapan Huruf سَ شَ صَ ضَ',
    focusRule: 'Pembeda Tipis (س/ش) & Tebal (ص/ض)',
    guideSummary:
      'Jaga ketipisan سَ dan شَ serta ketebalan صَ dan ضَ tanpa menambah harakat panjang.',
    lines: [
      [['سَ', 'sa'], ['شَ', 'sya'], ['صَ', 'sha'], ['ضَ', 'dha']],
      [['صَ', 'sha'], ['سَ', 'sa'], ['ضَ', 'dha'], ['شَ', 'sya']],
      [['شَ', 'sya'], ['ضَ', 'dha'], ['سَ', 'sa'], ['صَ', 'sha']],
      [['ضَ', 'dha'], ['صَ', 'sha'], ['شَ', 'sya'], ['سَ', 'sa']],
      [['دَسَ', 'da-sa'], ['رَشَ', 'ra-sya'], ['زَصَ', 'za-sha'], ['أَضَ', 'a-dha']],
      [['ذَ', 'dza'], ['زَ', 'za'], ['ثَ', 'tsa'], ['دَ', 'da']],
    ],
  },
  {
    pageNumber: 20,
    title: 'Pengenalan Huruf Tha (طَ)',
    focusRule: 'Tha Tebal (Ujung Lidah & Pangkal Lidah Naik)',
    guideSummary:
      'Bedakan dengan تَ: طَ diucapkan tebal dan mantap dari pangkal gigi atas dengan pangkal lidah naik.',
    lines: [
      [['طَ', 'tha'], ['طَ', 'tha'], ['تَ', 'ta'], ['طَ', 'tha']],
      [['تَ', 'ta'], ['طَ', 'tha'], ['دَ', 'da'], ['ضَ', 'dha']],
      [['طَ', 'tha'], ['صَ', 'sha'], ['شَ', 'sya'], ['سَ', 'sa']],
      [['خَ', 'kha'], ['طَ', 'tha'], ['حَ', 'ha'], ['جَ', 'ja']],
      [['أَطَ', 'a-tha'], ['دَطَ', 'da-tha'], ['رَطَ', 'ra-tha'], ['زَطَ', 'za-tha']],
      [['طَ', 'tha'], ['ضَ', 'dha'], ['صَ', 'sha'], ['تَ', 'ta']],
    ],
  },
  {
    pageNumber: 21,
    title: 'Pengenalan Huruf Zha (ظَ)',
    focusRule: 'Zha Tebal (Ujung Lidah ke Ujung Gigi)',
    guideSummary:
      'Ujung lidah seperti ذَ namun pangkal lidah terangkat sehingga berbunyi tebal: "zha".',
    lines: [
      [['ظَ', 'zha'], ['ظَ', 'zha'], ['طَ', 'tha'], ['ظَ', 'zha']],
      [['طَ', 'tha'], ['ظَ', 'zha'], ['ذَ', 'dza'], ['زَ', 'za']],
      [['ظَ', 'zha'], ['ضَ', 'dha'], ['صَ', 'sha'], ['سَ', 'sa']],
      [['شَ', 'sya'], ['ظَ', 'zha'], ['ثَ', 'tsa'], ['تَ', 'ta']],
      [['أَظَ', 'a-zha'], ['ذَظَ', 'dza-zha'], ['رَظَ', 'ra-zha'], ['دَظَ', 'da-zha']],
      [['ظَ', 'zha'], ['طَ', 'tha'], ['ذَ', 'dza'], ['ضَ', 'dha']],
    ],
  },
  {
    pageNumber: 22,
    title: 'Pengenalan Huruf ‘Ain (عَ)',
    focusRule: 'Ain Tengah Tenggorokan',
    guideSummary:
      'Tekan ringan bagian tengah tenggorokan untuk bunyi "\'a" yang bersih (bedakan dengan أَ).',
    lines: [
      [['عَ', "'a"], ['عَ', "'a"], ['أَ', 'a'], ['عَ', "'a"]],
      [['عَ', "'a"], ['حَ', 'ha'], ['خَ', 'kha'], ['جَ', 'ja']],
      [['أَ', 'a'], ['عَ', "'a"], ['طَ', 'tha'], ['ظَ', 'zha']],
      [['ضَ', 'dha'], ['عَ', "'a"], ['صَ', 'sha'], ['شَ', 'sya']],
      [['دَعَ', "da-'a"], ['رَعَ', "ra-'a"], ['زَعَ', "za-'a"], ['ذَعَ', "dza-'a"]],
      [['عَ', "'a"], ['أَ', 'a'], ['طَ', 'tha'], ['حَ', 'ha']],
    ],
  },
  {
    pageNumber: 23,
    title: 'Pengenalan Huruf Ghain (غَ)',
    focusRule: 'Ghain Tenggorokan Atas',
    guideSummary:
      'Bunyi "gha" halus di bagian atas tenggorokan. Bedakan dengan خَ dan عَ.',
    lines: [
      [['غَ', 'gha'], ['غَ', 'gha'], ['عَ', "'a"], ['غَ', 'gha']],
      [['عَ', "'a"], ['غَ', 'gha'], ['خَ', 'kha'], ['حَ', 'ha']],
      [['غَ', 'gha'], ['ظَ', 'zha'], ['طَ', 'tha'], ['ضَ', 'dha']],
      [['صَ', 'sha'], ['غَ', 'gha'], ['سَ', 'sa'], ['شَ', 'sya']],
      [['أَغَ', 'a-gha'], ['دَغَ', 'da-gha'], ['رَغَ', 'ra-gha'], ['زَغَ', 'za-gha']],
      [['غَ', 'gha'], ['عَ', "'a"], ['خَ', 'kha'], ['أَ', 'a']],
    ],
  },
  {
    pageNumber: 24,
    title: 'Pengenalan Huruf Fa (فَ) & Qaf (قَ)',
    focusRule: 'Makhraj Bibir (فَ) vs Pangkal Lidah Tebal (قَ)',
    guideSummary:
      'فَ bertitik satu diucapkan dari gigi atas ke bibir bawah; قَ bertitik dua diucapkan tebal dari pangkal lidah.',
    lines: [
      [['فَ', 'fa'], ['فَ', 'fa'], ['قَ', 'qa'], ['فَ', 'fa']],
      [['قَ', 'qa'], ['قَ', 'qa'], ['فَ', 'fa'], ['قَ', 'qa']],
      [['فَ', 'fa'], ['قَ', 'qa'], ['غَ', 'gha'], ['عَ', "'a"]],
      [['ظَ', 'zha'], ['فَ', 'fa'], ['طَ', 'tha'], ['قَ', 'qa']],
      [['أَفَ', 'a-fa'], ['أَقَ', 'a-qa'], ['رَفَ', 'ra-fa'], ['رَقَ', 'ra-qa']],
      [['فَ', 'fa'], ['قَ', 'qa'], ['ثَ', 'tsa'], ['خَ', 'kha']],
    ],
  },
  {
    pageNumber: 25,
    title: 'Pengenalan Huruf Kaf (كَ) & Lam (لَ)',
    focusRule: 'Kaf Tipis (كَ) vs Qaf Tebal (قَ) & Lam (لَ)',
    guideSummary:
      'Kaf (كَ) diucapkan lebih ringan dan tipis daripada Qaf (قَ). Lam (لَ) diucapkan dari ujung lidah ke gusi atas.',
    lines: [
      [['كَ', 'ka'], ['كَ', 'ka'], ['قَ', 'qa'], ['كَ', 'ka']],
      [['لَ', 'la'], ['لَ', 'la'], ['كَ', 'ka'], ['لَ', 'la']],
      [['قَ', 'qa'], ['كَ', 'ka'], ['لَ', 'la'], ['فَ', 'fa']],
      [['كَ', 'ka'], ['لَ', 'la'], ['عَ', "'a"], ['غَ', 'gha']],
      [['دَكَ', 'da-ka'], ['دَلَ', 'da-la'], ['أَكَ', 'a-ka'], ['أَلَ', 'a-la']],
      [['كَ', 'ka'], ['قَ', 'qa'], ['لَ', 'la'], ['فَ', 'fa']],
    ],
  },
  {
    pageNumber: 26,
    title: 'Pengenalan Huruf Mim (مَ) & Nun (نَ)',
    focusRule: 'Makhraj Mim (Bibir) & Nun (Ujung Lidah)',
    guideSummary:
      'مَ diucapkan dengan merapatkan bibir secara ringan; نَ diucapkan dengan ujung lidah menyentuh gusi atas.',
    lines: [
      [['مَ', 'ma'], ['مَ', 'ma'], ['نَ', 'na'], ['مَ', 'ma']],
      [['نَ', 'na'], ['نَ', 'na'], ['مَ', 'ma'], ['نَ', 'na']],
      [['كَ', 'ka'], ['لَ', 'la'], ['مَ', 'ma'], ['نَ', 'na']],
      [['مَ', 'ma'], ['فَ', 'fa'], ['نَ', 'na'], ['قَ', 'qa']],
      [['أَمَ', 'a-ma'], ['أَنَ', 'a-na'], ['دَمَ', 'da-ma'], ['رَنَ', 'ra-na']],
      [['نَ', 'na'], ['مَ', 'ma'], ['تَ', 'ta'], ['بَ', 'ba']],
    ],
  },
  {
    pageNumber: 27,
    title: 'Pengenalan Huruf وَ, هـَ, ءَ, يَ',
    focusRule: 'Empat Huruf Akhir Hijaiyah',
    guideSummary:
      'وَ memonyongkan bibir, هـَ dari pangkal tenggorokan (ha besar), ءَ hamzah tegas, dan يَ dari tengah lidah.',
    lines: [
      [['وَ', 'wa'], ['هـَ', 'ha'], ['ءَ', 'a'], ['يَ', 'ya']],
      [['هـَ', 'ha'], ['حَ', 'ha'], ['وَ', 'wa'], ['يَ', 'ya']],
      [['ءَ', 'a'], ['عَ', "'a"], ['نَ', 'na'], ['مَ', 'ma']],
      [['وَ', 'wa'], ['لَ', 'la'], ['كَ', 'ka'], ['يَ', 'ya']],
      [['وَدَ', 'wa-da'], ['وَهَ', 'wa-ha'], ['وَرَ', 'wa-ra'], ['وَزَ', 'wa-za']],
      [['هـَ', 'ha'], ['ءَ', 'a'], ['يَ', 'ya'], ['وَ', 'wa']],
    ],
  },
  {
    pageNumber: 28,
    title: 'Evaluasi EBTA 1: Kemiripan Tenggorokan & Lidah',
    focusRule: 'Pembeda أ/ع, ح/هـ/خ, ت/ث/ذ/ز/س',
    guideSummary:
      'Latihan ketelitian makhraj pasangan huruf yang bunyinya berdekatan sebelum lulus Jilid 1.',
    lines: [
      [['أَ', 'a'], ['عَ', "'a"], ['حَ', 'ha'], ['هـَ', 'ha']],
      [['خَ', 'kha'], ['غَ', 'gha'], ['ثَ', 'tsa'], ['سَ', 'sa']],
      [['ذَ', 'dza'], ['زَ', 'za'], ['شَ', 'sya'], ['جَ', 'ja']],
      [['تَ', 'ta'], ['دَ', 'da'], ['بَ', 'ba'], ['نَ', 'na']],
      [['دَعَ', "da-'a"], ['ذَرَ', 'dza-ra'], ['وَهَ', 'wa-ha'], ['رَزَ', 'ra-za']],
      [['أَحَ', 'a-ha'], ['أَخَ', 'a-kha'], ['أَغَ', 'a-gha'], ['أَعَ', "a-'a"]],
    ],
  },
  {
    pageNumber: 29,
    title: 'Evaluasi EBTA 2: Huruf Tipis vs Tebal (Isti’la)',
    focusRule: 'Konsistensi Ketebalan خ ص ض ط ظ غ ق',
    guideSummary:
      'Bedakan dengan mantap huruf tipis dan huruf tebal dengan ketukan pendek yang sama rata.',
    lines: [
      [['سَ', 'sa'], ['صَ', 'sha'], ['دَ', 'da'], ['ضَ', 'dha']],
      [['تَ', 'ta'], ['طَ', 'tha'], ['ذَ', 'dza'], ['ظَ', 'zha']],
      [['كَ', 'ka'], ['قَ', 'qa'], ['حَ', 'ha'], ['خَ', 'kha']],
      [['عَ', "'a"], ['غَ', 'gha'], ['فَ', 'fa'], ['لَ', 'la']],
      [['رَصَ', 'ra-sha'], ['دَضَ', 'da-dha'], ['وَطَ', 'wa-tha'], ['ذَظَ', 'dza-zha']],
      [['زَقَ', 'za-qa'], ['رَكَ', 'ra-ka'], ['وَغَ', 'wa-gha'], ['أَخَ', 'a-kha']],
    ],
  },
  {
    pageNumber: 30,
    title: 'Evaluasi Akhir Jilid 1 (Khatam Jilid 1)',
    focusRule: 'Penguasaan 29 Huruf Hijaiyah Fathah',
    guideSummary:
      'Uji kelancaran seluruh huruf Hijaiyah berharakat fathah secara acak, pendek, dan fasih sebagai syarat naik Jilid 2.',
    lines: [
      [['أَ', 'a'], ['خَ', 'kha'], ['صَ', 'sha'], ['قَ', 'qa']],
      [['ثَ', 'tsa'], ['ذَ', 'dza'], ['ضَ', 'dha'], ['عَ', "'a"]],
      [['حَ', 'ha'], ['زَ', 'za'], ['طَ', 'tha'], ['غَ', 'gha']],
      [['جَ', 'ja'], ['شَ', 'sya'], ['ظَ', 'zha'], ['هـَ', 'ha']],
      [['دَرَسَ', 'da-ra-sa'], ['ذَرَأَ', 'dza-ra-a'], ['وَجَدَ', 'wa-ja-da'], ['وَرَثَ', 'wa-ra-tsa']],
      [['كَ', 'ka'], ['لَ', 'la'], ['مَ', 'ma'], ['نَ', 'na']],
    ],
  },
];

export const IQRO_JILID_1 = buildIqroVolumeLessons(1, JILID_1_SPECS);
