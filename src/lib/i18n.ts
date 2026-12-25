export type Locale = 'en' | 'hi' | 'mr';

export interface LocaleOption {
  id: Locale;
  label: string;
  nativeLabel: string;
}

export const LOCALES: readonly LocaleOption[] = [
  { id: 'en', label: 'EN', nativeLabel: 'English' },
  { id: 'hi', label: 'हिन्दी', nativeLabel: 'हिन्दी' },
  { id: 'mr', label: 'मराठी', nativeLabel: 'मराठी' },
] as const;

export interface Translations {
  // Header & branding
  brandName: string;
  brandSubtitle: string;
  languageLabel: string;
  sheetSizeLabel: string;
  shareLink: string;
  linkCopied: string;
  shareFailed: string;
  printCutSheet: string;

  // Canvas tabs
  tab3d: string;
  tabCutMap: string;
  tabQuote: string;

  // Inspector steps
  step1: string;
  step2: string;
  step3: string;
  step1Short: string;
  step2Short: string;
  step3Short: string;

  // Live summary pill & workbench hints
  sheets18mm: string;
  sheets6mm: string;
  totalSheets: string;
  estTotal: string;
  unplacedBadge: string;
  keyboardHint: string;
  clickHint: string;
  selectedPartTitle: string;
  clearSelection: string;
  aiParsedBadge: string;
  fallbackBadge: string;
  openInputBtn: string;
  closeLabel: string;
  openLabel: string;

  // AssumptionsCard
  assumptionsTitle: string;
  confirmAll: string;
  allConfirmed: string;
  confirmedLabel: string;
  confirmLabel: string;
  sourceVoice: string;
  sourceSketch: string;
  sourceDefault: string;
  warningsTitle: string;
  noWarnings: string;
  noAssumptions: string;
  quickDefaultsTitle: string;
  unconfirmedCount: string;
  gradeLabel: string;
  depthLabel: string;
  warningExceedsSheet: string;
  warningShelfSpan: string;
  warningDoorWide: string;
  warningHangingDepth: string;

  // ParametricTuner
  tunerTitle: string;
  dimensionsTitle: string;
  widthLabel: string;
  heightLabel: string;
  boardCutTitle: string;
  plywoodGradeLabel: string;
  kerfLabel: string;
  edgeTrimLabel: string;
  finishLabel: string;
  bayEditorTitle: string;
  columnsLabel: string;
  addColumn: string;
  removeColumn: string;
  contentShelves: string;
  contentDrawers: string;
  contentHanging: string;
  countLabel: string;
  doorLabel: string;
  doorHinged: string;
  doorNone: string;
  layoutInvalid: string;

  // Finish labels
  finishRawPly: string;
  finishWarmOak: string;
  finishTeak: string;
  finishMatteSlate: string;

  // Units
  unitMm: string;
  unitFt: string;

  // Schema field names
  fieldLabels: Record<string, string>;
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  en: {
    brandName: 'MistriCAD AI',
    brandSubtitle: 'Wardrobe Drafting & Cut-List Studio',
    languageLabel: 'Language',
    sheetSizeLabel: 'Sheet Size',
    shareLink: 'Share Link',
    linkCopied: 'Link Copied',
    shareFailed: 'Copy Failed',
    printCutSheet: 'Print Cut Sheet',

    tab3d: '3D CAD Studio',
    tabCutMap: '2D Cut Map',
    tabQuote: 'INR Quote & BOM',

    step1: '1. Sketch & Voice',
    step2: '2. Confirm Assumptions',
    step3: '3. Tune Parameters',
    step1Short: 'Input',
    step2Short: 'Assumptions',
    step3Short: 'Tune',

    sheets18mm: '18 mm Sheets',
    sheets6mm: '6 mm Sheets',
    totalSheets: 'Total Sheets',
    estTotal: 'Est. Total (₹)',
    unplacedBadge: 'Unplaced',
    keyboardHint: 'Drag to orbit · Scroll to zoom · Keys 1–3 switch views',
    clickHint: 'Click any panel to inspect dimensions & cut location',
    selectedPartTitle: 'Selected Panel',
    clearSelection: 'Clear',
    aiParsedBadge: 'AI Parsed',
    fallbackBadge: 'Sample Fallback',
    openInputBtn: 'Edit Sketch / Voice',
    closeLabel: 'Close',
    openLabel: 'Open',

    assumptionsTitle: 'Design Assumptions',
    confirmAll: 'Confirm All Assumptions',
    allConfirmed: 'All Confirmed',
    confirmedLabel: 'Confirmed',
    confirmLabel: 'Confirm',
    sourceVoice: 'Voice',
    sourceSketch: 'Sketch',
    sourceDefault: 'Default',
    warningsTitle: 'Structural & Cut Warnings',
    noWarnings: 'No structural or sheet-fit warnings',
    noAssumptions: 'No unconfirmed assumptions recorded for this design.',
    quickDefaultsTitle: 'Quick Defaults',
    unconfirmedCount: 'unconfirmed',
    gradeLabel: 'Grade',
    depthLabel: 'Depth',
    warningExceedsSheet: 'Panel exceeds usable sheet area after edge trim. Reduce size or switch to 8×4 ft sheet.',
    warningShelfSpan: 'Shelf span exceeds 900 mm — add a vertical divider to prevent sagging.',
    warningDoorWide: 'Door leaf is wider than 600 mm — hinges may droop over time.',
    warningHangingDepth: 'Internal depth is under 500 mm — hangers may brush against doors.',

    tunerTitle: 'Parametric Controls',
    dimensionsTitle: 'Overall Dimensions',
    widthLabel: 'Width',
    heightLabel: 'Height',
    boardCutTitle: 'Board & Cut Settings',
    plywoodGradeLabel: 'Plywood Grade (BWP / BWR / MR / MDF)',
    kerfLabel: 'Saw Kerf',
    edgeTrimLabel: 'Edge Trim',
    finishLabel: '3D Finish',
    bayEditorTitle: 'Columns & Bays',
    columnsLabel: 'Columns',
    addColumn: 'Add Column',
    removeColumn: 'Remove',
    contentShelves: 'Shelves',
    contentDrawers: 'Drawers',
    contentHanging: 'Hanging',
    countLabel: 'Count',
    doorLabel: 'Door',
    doorHinged: 'Hinged',
    doorNone: 'None',
    layoutInvalid: 'Invalid layout change — reverted to last valid design.',

    finishRawPly: 'Raw Ply',
    finishWarmOak: 'Warm Oak',
    finishTeak: 'Teak',
    finishMatteSlate: 'Matte Slate',

    unitMm: 'mm',
    unitFt: 'ft',

    fieldLabels: {
      widthMm: 'Width (mm)',
      heightMm: 'Height (mm)',
      depthMm: 'Depth (mm)',
      boardThicknessMm: 'Board Thickness (18 mm)',
      backThicknessMm: 'Back Panel Thickness (6 mm)',
      plywoodGrade: 'Plywood Grade',
      sheetSize: 'Sheet Size (ft)',
      root: 'Cabinet Layout',
      layout: 'Cabinet Layout',
    },
  },
  hi: {
    brandName: 'MistriCAD AI',
    brandSubtitle: 'वार्डरोब ड्राफ्टिंग और कट-लिस्ट स्टूडियो',
    languageLabel: 'भाषा',
    sheetSizeLabel: 'शीट साइज़',
    shareLink: 'लिंक शेयर करें',
    linkCopied: 'लिंक कॉपी हुआ',
    shareFailed: 'कॉपी नहीं हुआ',
    printCutSheet: 'कट शीट प्रिंट करें',

    tab3d: '3D CAD स्टूडियो',
    tabCutMap: '2D कट मैप',
    tabQuote: '₹ कोट और BOM',

    step1: '1. स्केच और आवाज़',
    step2: '2. अनुमान की पुष्टि करें',
    step3: '3. माप बदलें',
    step1Short: 'इनपुट',
    step2Short: 'अनुमान',
    step3Short: 'माप',

    sheets18mm: '18 mm शीट',
    sheets6mm: '6 mm शीट',
    totalSheets: 'कुल शीट',
    estTotal: 'अनुमानित कुल (₹)',
    unplacedBadge: 'अनप्लेस्ड',
    keyboardHint: 'घुमाने के लिए ड्रैग · ज़ूम के लिए स्क्रॉल · 1–3 व्यू बदलें',
    clickHint: 'माप और कट स्थान देखने के लिए किसी भी पैनल पर क्लिक करें',
    selectedPartTitle: 'चुना हुआ पैनल',
    clearSelection: 'हटाएँ',
    aiParsedBadge: 'AI द्वारा पढ़ा गया',
    fallbackBadge: 'सैंपल फ़ॉलबैक',
    openInputBtn: 'स्केच / आवाज़ बदलें',
    closeLabel: 'बंद करें',
    openLabel: 'खोलें',

    assumptionsTitle: 'डिज़ाइन अनुमान',
    confirmAll: 'सभी अनुमान कन्फ़र्म करें',
    allConfirmed: 'सभी कन्फ़र्म हैं',
    confirmedLabel: 'कन्फ़र्म',
    confirmLabel: 'कन्फ़र्म करें',
    sourceVoice: 'आवाज़',
    sourceSketch: 'स्केच',
    sourceDefault: 'डिफ़ॉल्ट',
    warningsTitle: 'मज़बूती और कट चेतावनियाँ',
    noWarnings: 'कोई स्ट्रक्चरल या शीट-फ़िट चेतावनी नहीं',
    noAssumptions: 'इस डिज़ाइन के लिए कोई अतिरिक्त अनुमान दर्ज नहीं है।',
    quickDefaultsTitle: 'त्वरित डिफ़ॉल्ट',
    unconfirmedCount: 'अपुष्ट',
    gradeLabel: 'ग्रेड',
    depthLabel: 'गहराई',
    warningExceedsSheet: 'एज ट्रिम के बाद पैनल शीट से बड़ा है। साइज़ घटाएँ या 8×4 ft शीट चुनें।',
    warningShelfSpan: 'शेल्फ़ की चौड़ाई 900 mm से अधिक है — झुकने से बचाने के लिए बीच में पार्टिशन लगाएँ।',
    warningDoorWide: 'दरवाज़े का पल्ला 600 mm से चौड़ा है — कब्ज़ों पर ज़्यादा लोड आ सकता है।',
    warningHangingDepth: 'अंदर की गहराई 500 mm से कम है — हैंगर दरवाज़े से टकरा सकते हैं।',

    tunerTitle: 'पैरामीट्रिक कंट्रोल',
    dimensionsTitle: 'कुल माप',
    widthLabel: 'चौड़ाई',
    heightLabel: 'ऊँचाई',
    boardCutTitle: 'बोर्ड और कट सेटिंग्स',
    plywoodGradeLabel: 'प्लाईवुड ग्रेड (BWP / BWR / MR / MDF)',
    kerfLabel: 'आरी कट (Kerf)',
    edgeTrimLabel: 'एज ट्रिम',
    finishLabel: '3D फ़िनिश',
    bayEditorTitle: 'कॉलम और हिस्से',
    columnsLabel: 'कॉलम',
    addColumn: 'कॉलम जोड़ें',
    removeColumn: 'हटाएँ',
    contentShelves: 'शेल्फ़',
    contentDrawers: 'दराज',
    contentHanging: 'हैंगिंग',
    countLabel: 'संख्या',
    doorLabel: 'दरवाज़ा',
    doorHinged: 'कब्ज़े वाला',
    doorNone: 'बिना दरवाज़ा',
    layoutInvalid: 'यह बदलाव अमान्य है — पिछला सही डिज़ाइन रखा गया।',

    finishRawPly: 'कच्चा प्लाई',
    finishWarmOak: 'वॉर्म ओक',
    finishTeak: 'सागौन (Teak)',
    finishMatteSlate: 'मैट स्लेट',

    unitMm: 'mm',
    unitFt: 'ft',

    fieldLabels: {
      widthMm: 'चौड़ाई (mm)',
      heightMm: 'ऊँचाई (mm)',
      depthMm: 'गहराई (mm)',
      boardThicknessMm: 'बोर्ड मोटाई (18 mm)',
      backThicknessMm: 'बैक पैनल मोटाई (6 mm)',
      plywoodGrade: 'प्लाईवुड ग्रेड',
      sheetSize: 'शीट साइज़ (ft)',
      root: 'अलमारी लेआउट',
      layout: 'अलमारी लेआउट',
    },
  },
  mr: {
    brandName: 'MistriCAD AI',
    brandSubtitle: 'वॉर्डरोब ड्राफ्टिंग आणि कट-लिस्ट स्टुडिओ',
    languageLabel: 'भाषा',
    sheetSizeLabel: 'शीट साइझ',
    shareLink: 'लिंक शेअर करा',
    linkCopied: 'लिंक कॉपी झाली',
    shareFailed: 'कॉपी अयशस्वी',
    printCutSheet: 'कट शीट प्रिंट करा',

    tab3d: '3D CAD स्टुडिओ',
    tabCutMap: '2D कट मॅप',
    tabQuote: '₹ कोट आणि BOM',

    step1: '1. स्केच आणि आवाज',
    step2: '2. गृहीतकांची खात्री करा',
    step3: '3. मापे बदला',
    step1Short: 'इनपुट',
    step2Short: 'गृहीतके',
    step3Short: 'मापे',

    sheets18mm: '18 mm शीट',
    sheets6mm: '6 mm शीट',
    totalSheets: 'एकूण शीट',
    estTotal: 'अंदाजे एकूण (₹)',
    unplacedBadge: 'अनप्लेस्ड',
    keyboardHint: 'फिरवण्यासाठी ड्रॅग · झूमसाठी स्क्रोल · 1–3 व्ह्यू बदला',
    clickHint: 'माप आणि कट जागा पाहण्यासाठी कोणत्याही पॅनेलवर क्लिक करा',
    selectedPartTitle: 'निवडलेले पॅनेल',
    clearSelection: 'काढा',
    aiParsedBadge: 'AI द्वारे वाचले',
    fallbackBadge: 'सॅम्पल फॉलबॅक',
    openInputBtn: 'स्केच / आवाज बदला',
    closeLabel: 'बंद करा',
    openLabel: 'उघडा',

    assumptionsTitle: 'डिझाइन गृहीतके',
    confirmAll: 'सर्व गृहीतके कन्फर्म करा',
    allConfirmed: 'सर्व कन्फर्म आहेत',
    confirmedLabel: 'कन्फर्म',
    confirmLabel: 'कन्फर्म करा',
    sourceVoice: 'आवाज',
    sourceSketch: 'स्केच',
    sourceDefault: 'डिफॉल्ट',
    warningsTitle: 'मजबुती आणि कट सूचना',
    noWarnings: 'कोणतीही स्ट्रक्चरल किंवा शीट-फिट सूचना नाही',
    noAssumptions: 'या डिझाइनसाठी अतिरिक्त गृहीतके नोंदलेली नाहीत.',
    quickDefaultsTitle: 'जलद डिफॉल्ट',
    unconfirmedCount: 'अनिश्चित',
    gradeLabel: 'ग्रेड',
    depthLabel: 'खोली',
    warningExceedsSheet: 'एज ट्रिमनंतर पॅनेल शीटपेक्षा मोठे आहे. माप कमी करा किंवा 8×4 ft शीट निवडा.',
    warningShelfSpan: 'शेल्फची रुंदी 900 mm पेक्षा जास्त आहे — वाकू नये म्हणून मधला पार्टिशन टाका.',
    warningDoorWide: 'दरवाजाचे पल्ले 600 mm पेक्षा रुंद आहेत — बिजागऱ्यांवर भार येऊ शकतो.',
    warningHangingDepth: 'आतील खोली 500 mm पेक्षा कमी आहे — हँगर दरवाजाला लागू शकतात.',

    tunerTitle: 'पॅरामेट्रिक कंट्रोल',
    dimensionsTitle: 'एकूण मापे',
    widthLabel: 'रुंदी',
    heightLabel: 'उंची',
    boardCutTitle: 'बोर्ड आणि कट सेटिंग्ज',
    plywoodGradeLabel: 'प्लायवुड ग्रेड (BWP / BWR / MR / MDF)',
    kerfLabel: 'करवत कट (Kerf)',
    edgeTrimLabel: 'एज ट्रिम',
    finishLabel: '3D फिनिश',
    bayEditorTitle: 'कॉलम आणि कप्पे',
    columnsLabel: 'कॉलम',
    addColumn: 'कॉलम जोडा',
    removeColumn: 'काढा',
    contentShelves: 'शेल्फ',
    contentDrawers: 'ड्रॉवर',
    contentHanging: 'हँगिंग',
    countLabel: 'संख्या',
    doorLabel: 'दरवाजा',
    doorHinged: 'बिजागरीचा',
    doorNone: 'दरवाजा नाही',
    layoutInvalid: 'हा बदल अमान्य आहे — मागील योग्य डिझाइन कायम ठेवले.',

    finishRawPly: 'कच्चा प्लाय',
    finishWarmOak: 'वॉर्म ओक',
    finishTeak: 'सागवान (Teak)',
    finishMatteSlate: 'मॅट स्लेट',

    unitMm: 'mm',
    unitFt: 'ft',

    fieldLabels: {
      widthMm: 'रुंदी (mm)',
      heightMm: 'उंची (mm)',
      depthMm: 'खोली (mm)',
      boardThicknessMm: 'बोर्ड जाडी (18 mm)',
      backThicknessMm: 'बॅक पॅनेल जाडी (6 mm)',
      plywoodGrade: 'प्लायवुड ग्रेड',
      sheetSize: 'शीट साइझ (ft)',
      root: 'कपाट लेआउट',
      layout: 'कपाट लेआउट',
    },
  },
};

export function getTranslations(locale: Locale): Translations {
  return TRANSLATIONS[locale] ?? TRANSLATIONS.en;
}
