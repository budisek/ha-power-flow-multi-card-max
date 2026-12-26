/**
 * Max addition: only the words on the card itself, for the languages whose settings are not translated yet
 * (those stay in English). A full translation gets its own file next to this one and leaves this list.
 */
import type { Key, Texts } from '.';

/** The order of the words in each line below. */
export const CARD_KEYS = ['grid', 'low_carbon', 'home', 'solar', 'battery', 'consumers', 'other', 'energy_dashboard', 'outage'] as const satisfies readonly Key[];

const WORDS: Record<string, string> = {
  af: 'Netwerk|Lae koolstof|Huis|Son|Battery|Verbruikers|Ander|Energiepaneel|Kragonderbreking',
  ar: 'الشبكة|منخفض الكربون|المنزل|الطاقة الشمسية|البطارية|المستهلكون|أخرى|لوحة الطاقة|انقطاع',
  bg: 'Мрежа|Нисковъглеродна|Дом|Слънце|Батерия|Консуматори|Други|Табло „Енергия“|Прекъсване',
  bn: 'গ্রিড|স্বল্প-কার্বন|বাড়ি|সৌর|ব্যাটারি|ব্যবহারকারী|অন্যান্য|শক্তি ড্যাশবোর্ড|বিদ্যুৎ বিভ্রাট',
  bs: 'Mreža|Niskougljično|Dom|Sunce|Baterija|Potrošači|Ostalo|Ploča Energija|Nestanak',
  cy: 'Grid|Carbon isel|Cartref|Solar|Batri|Defnyddwyr|Arall|Dangosfwrdd ynni|Toriad',
  el: 'Δίκτυο|Χαμηλός άνθρακας|Σπίτι|Ηλιακά|Μπαταρία|Καταναλωτές|Άλλα|Πίνακας ενέργειας|Διακοπή',
  eo: 'Reto|Malaltkarbona|Hejmo|Suno|Baterio|Konsumantoj|Alia|Energia panelo|Paneo',
  et: 'Võrk|Vähese CO₂-ga|Kodu|Päike|Aku|Tarbijad|Muu|Energia töölaud|Katkestus',
  eu: 'Sarea|Karbono gutxikoa|Etxea|Eguzkia|Bateria|Kontsumitzaileak|Besteak|Energia-panela|Etenaldia',
  fa: 'شبکه|کم‌کربن|خانه|خورشیدی|باتری|مصرف‌کننده‌ها|سایر|داشبورد انرژی|قطعی برق',
  fy: 'Net|CO₂-earm|Hûs|Sinne|Batterij|Ferbrûkers|Oars|Enerzjy-dashboard|Steuring',
  ga: 'Eangach|Ísealcharbóin|Baile|Grian|Ceallra|Tomhaltóirí|Eile|Deais fuinnimh|Gearradh',
  gl: 'Rede|Baixa en carbono|Casa|Solar|Batería|Consumidores|Outros|Panel de Enerxía|Corte',
  gsw: 'Netz|CO₂-arm|Huus|Solar|Batterie|Verbruucher|Anders|Energie-Dashboard|Stromusfall',
  he: 'רשת|דל פחמן|בית|סולארי|סוללה|צרכנים|אחר|לוח האנרגיה|הפסקת חשמל',
  hi: 'ग्रिड|कम कार्बन|घर|सौर|बैटरी|उपभोक्ता|अन्य|ऊर्जा डैशबोर्ड|बिजली गुल',
  hy: 'Ցանց|Ցածր ածխածին|Տուն|Արև|Մարտկոց|Սպառողներ|Այլ|Էներգիայի վահանակ|Անջատում',
  id: 'Jaringan|Rendah karbon|Rumah|Surya|Baterai|Konsumen|Lainnya|Dasbor energi|Padam',
  is: 'Dreifikerfi|Kolefnislítið|Heimili|Sól|Rafhlaða|Notendur|Annað|Orkustjórnborð|Rafmagnsleysi',
  ja: '電力網|低炭素|家|太陽光|バッテリー|消費機器|その他|エネルギーダッシュボード|停電',
  ka: 'ქსელი|დაბალნახშირბადი|სახლი|მზე|ბატარეა|მომხმარებლები|სხვა|ენერგიის დაფა|გათიშვა',
  ko: '전력망|저탄소|집|태양광|배터리|소비 기기|기타|에너지 대시보드|정전',
  lb: 'Netz|CO₂-aarm|Haus|Solar|Batterie|Verbraucher|Anerer|Energie-Dashboard|Stroumausfall',
  lt: 'Tinklas|Mažai anglies|Namai|Saulė|Baterija|Vartotojai|Kita|Energijos skydelis|Dingo elektra',
  lv: 'Tīkls|Zema oglekļa|Mājas|Saule|Akumulators|Patērētāji|Cits|Enerģijas panelis|Pārtraukums',
  mk: 'Мрежа|Нискојаглеродна|Дом|Сонце|Батерија|Потрошувачи|Друго|Табла за енергија|Прекин',
  ml: 'ഗ്രിഡ്|കുറഞ്ഞ കാർബൺ|വീട്|സൗരോർജ്ജം|ബാറ്ററി|ഉപഭോക്താക്കൾ|മറ്റുള്ളവ|ഊർജ്ജ ഡാഷ്‌ബോർഡ്|വൈദ്യുതി മുടക്കം',
  ms: 'Grid|Rendah karbon|Rumah|Suria|Bateri|Pengguna|Lain-lain|Papan pemuka tenaga|Terputus',
  nn: 'Nett|Lågutslepp|Heim|Sol|Batteri|Forbrukarar|Anna|Energipanel|Straumbrot',
  sq: 'Rrjeti|Karbon i ulët|Shtëpia|Diellore|Bateria|Konsumatorët|Të tjera|Paneli i energjisë|Ndërprerje',
  sr: 'Мрежа|Нискоугљенична|Дом|Сунце|Батерија|Потрошачи|Остало|Табла Енергија|Прекид',
  'sr-Latn': 'Mreža|Niskougljenična|Dom|Sunce|Baterija|Potrošači|Ostalo|Tabla Energija|Prekid',
  ta: 'மின்கட்டம்|குறை கார்பன்|வீடு|சூரிய சக்தி|பேட்டரி|நுகர்வோர்|மற்றவை|ஆற்றல் பலகை|மின்தடை',
  te: 'గ్రిడ్|తక్కువ కార్బన్|ఇల్లు|సౌర|బ్యాటరీ|వినియోగదారులు|ఇతర|శక్తి డాష్‌బోర్డ్|విద్యుత్ కోత',
  th: 'โครงข่ายไฟฟ้า|คาร์บอนต่ำ|บ้าน|แสงอาทิตย์|แบตเตอรี่|อุปกรณ์ที่ใช้ไฟ|อื่นๆ|แดชบอร์ดพลังงาน|ไฟดับ',
  ur: 'گرڈ|کم کاربن|گھر|شمسی|بیٹری|صارفین|دیگر|توانائی ڈیش بورڈ|بجلی بند',
  vi: 'Lưới điện|Ít carbon|Nhà|Mặt trời|Pin|Thiết bị tiêu thụ|Khác|Bảng năng lượng|Mất điện',
  'zh-Hant': '電網|低碳|家庭|太陽能|電池|用電設備|其他|能源儀表板|停電',
};

export const CARD_WORDS: Record<string, Texts> = Object.fromEntries(Object.entries(WORDS).map(([language, words]) => {
  const list = words.split('|');
  return [language, Object.fromEntries(CARD_KEYS.map((key, i) => [key, list[i]]))];
}));
