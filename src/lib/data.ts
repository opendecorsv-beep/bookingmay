export type BookingStatus = 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'clean';

export interface Booking {
  id: string;
  customerName: string;
  phone: string;
  dateTime: string;
  guestsCount: number;
  room: string;
  menu: string[];
  decorRequest: string;
  specialRequest: string;
  status: BookingStatus;
  
  // Tráº¡ng thÃ¡i cá»§a tá»«ng bá»™ pháº­n
  receptionStatus: TaskStatus;
  kitchenStatus: TaskStatus;
  floorStatus: TaskStatus;
}

export type CustomerType = 'booking' | 'walkin';
export type VisitStatus = 'dining' | 'left';
export type FeedbackRating = 'very_satisfied' | 'satisfied' | 'neutral' | 'unsatisfied' | 'none';

export interface ReceptionFeedback {
  rating?: FeedbackRating;
  comment?: string;
  tags?: string[];
  submittedAt?: string;
}

export interface ReceptionEntry {
  id: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  type: CustomerType;
  bookingId?: string;
  customerName: string;
  phone?: string;
  guestsCount: number;
  room?: string;
  status: VisitStatus;
  isCleaned?: boolean;
  cleanedAt?: string;
  notes?: string;
  feedback?: ReceptionFeedback;
  createdAt: string;
  updatedAt: string;
}

export interface PartyMenuItem {
  name: string;
  unit?: string; // ÄÄ¨A, BÃ¡t, Con, Pháº§n, KG, Ná»“i...
  quantity?: number | string; // 1, 0.7...
  note?: string; // Ghi chÃº
}

export interface PartyMenuSet {
  id: string;
  title: string; // Thá»±c ÄÆ¡n 1
  paxRange: string; // 8 - 10 NgÆ°á»i/ MÃ¢m
  price: number; // 5000000
  priceText: string; // 5.000.000 Ä‘
  description?: string;
  items: PartyMenuItem[];
  createdAt?: string;
  updatedAt?: string;
}

export const defaultPartyMenuSets: PartyMenuSet[] = [
  {
    id: "SET-01",
    title: "Thá»±c ÄÆ¡n 1",
    paxRange: "8 - 10 NgÆ°á»i/ MÃ¢m",
    price: 5000000,
    priceText: "5.000.000 Ä‘",
    description: "Thá»±c Ä‘Æ¡n tiá»‡c tiÃªu chuáº©n cho 8 - 10 ngÆ°á»i/ mÃ¢m gá»“m 9 mÃ³n Ä‘áº·c sáº¯c",
    items: [
      { name: "Gá»i Rau CÃ ng Cua vs Thá»‹t BÃ² Ãp Cháº£o", unit: "ÄÄ¨A", quantity: 1, note: "" },
      { name: "SÃºp MÄƒng TÃ¢y Cua Bá»ƒ", unit: "BÃ¡t", quantity: 1, note: "" },
      { name: "GÃ  Ta Háº¥p Náº¥m LÃ¡ ThÆ¡m", unit: "Con", quantity: 1, note: "" },
      { name: "ThÄƒn BÃ² Striploin Angus NÆ°á»›ng vs Sá»‘t TiÃªu Xanh", unit: "Pháº§n", quantity: 1, note: "" },
      { name: "CÃ¡ Há»“i Ãp Cháº£o vs Sá»‘t Chanh Leo", unit: "KG", quantity: 1, note: "" },
      { name: "TÃ´m SÃº Bá» LÃ² Phomai Ä‚n KÃ¨m BÃ¡nh MÃ¬ NÆ°á»›ng", unit: "KG", quantity: 0.7, note: "" },
      { name: "Láº©u Báº§u Báº¯p BÃ² SÆ°á»n Non", unit: "Ná»“i", quantity: 1, note: "" },
      { name: "Báº§u Non Luá»™c Cháº¥m Kho Quáº¹t", unit: "ÄÄ©a", quantity: 1, note: "" },
      { name: "Hoa Quáº£ TrÃ¡ng Miá»‡ng", unit: "ÄÄ©a", quantity: 1, note: "" }
    ],
    createdAt: "2026-10-16T00:00:00.000Z",
    updatedAt: "2026-10-16T00:00:00.000Z"
  }
];

export const defaultReceptionLogs: ReceptionEntry[] = [];


export const mockBookings: Booking[] = [
  {
    id: 'B001',
    customerName: 'Nguyá»…n VÄƒn A',
    phone: '0901234567',
    dateTime: '2026-10-07T18:30:00+07:00',
    guestsCount: 4,
    room: 'MÃ¢y 101',
    menu: ['Set Menu A', 'RÆ°á»£u Vang Äá»'],
    decorRequest: 'Trang trÃ­ bÃ n tiá»‡c lÃ£ng máº¡n, cÃ³ hoa há»“ng',
    specialRequest: 'KhÃ¡ch VIP, phá»¥c vá»¥ phÃ²ng riÃªng',
    status: 'confirmed',
    receptionStatus: 'done',
    kitchenStatus: 'in_progress',
    floorStatus: 'pending' // ChÆ°a hoÃ n thÃ nh decor
  },
  {
    id: 'B002',
    customerName: 'Tráº§n Thá»‹ B',
    phone: '0912345678',
    dateTime: '2026-10-08T19:00:00+07:00',
    guestsCount: 10,
    room: 'MÃ¢y 201',
    menu: ['A la carte', 'BÃ¡nh sinh nháº­t'],
    decorRequest: 'Sinh nháº­t, bong bÃ³ng Happy Birthday',
    specialRequest: 'NgÆ°á»i nhÃ  dá»‹ á»©ng háº£i sáº£n',
    status: 'pending',
    receptionStatus: 'pending',
    kitchenStatus: 'pending',
    floorStatus: 'pending'
  },
  {
    id: 'B003',
    customerName: 'LÃª VÄƒn C',
    phone: '0987654321',
    dateTime: '2026-10-07T20:00:00+07:00',
    guestsCount: 2,
    room: 'MÃ¢y 102',
    menu: ['Set Menu B'],
    decorRequest: 'KhÃ´ng',
    specialRequest: 'Ghi chÃº cáº§u hÃ´n',
    status: 'confirmed',
    receptionStatus: 'done',
    kitchenStatus: 'done',
    floorStatus: 'done'
  }
];

export interface SeafoodItem {
  id: string;
  name: string;
  qty: string;
  size: string;
  isUrgent?: boolean; // TÃ¬nh tráº¡ng Ä‘áº©y hÃ ng (hÃ ng ngá»£p cáº§n Ä‘áº©y gáº¥p)
  urgentNote?: string;
}

export interface SeafoodCategory {
  id: string;
  title: string;
  color: string;
  bgHeader: string;
  items: SeafoodItem[];
}

export const defaultSeafoodCategories: SeafoodCategory[] = [
  {
    id: "tom",
    title: "TÃ´m",
    color: "border-orange-200",
    bgHeader: "bg-orange-50/50",
    items: [
      { id: "tom_1", name: "HÃ¹m Alaska", qty: "8 con", size: "size 2-3kg" },
      { id: "tom_2", name: "HÃ¹m Ãšc", qty: "10 con", size: "size 1,5- 2kg" },
      { id: "tom_3", name: "HÃ¹m Baby", qty: "47 con", size: "size 0,3-0,5kg" },
      { id: "tom_4", name: "HÃ¹m BÃ´ng", qty: "19 con", size: "size 0,8- 1kg" },
      { id: "tom_5", name: "MÅ© Ni", qty: "11 con", size: "0,3-0,8kg" },
    ]
  },
  {
    id: "cua",
    title: "Cua",
    color: "border-red-200",
    bgHeader: "bg-red-50/50",
    items: [
      { id: "cua_1", name: "Cua hoÃ ng Ä‘áº¿", qty: "11 con", size: "2,5-3kg" },
      { id: "cua_2", name: "Cua gáº¡ch", qty: "LiÃªn há»‡", size: "" },
      { id: "cua_3", name: "Cua thá»‹t", qty: "LiÃªn há»‡", size: "" },
    ]
  },
  {
    id: "ca",
    title: "CÃ¡",
    color: "border-blue-200",
    bgHeader: "bg-blue-50/50",
    items: [
      { id: "ca_1", name: "MÃº Ä‘á»", qty: "9 con", size: "1,7 -2kg" },
      { id: "ca_2", name: "MÃº Ä‘en", qty: "11 con", size: "1,7-2kg" },
      { id: "ca_3", name: "BÆ¡n vÃ ng", qty: "5 con", size: "1,7-2kg" },
      { id: "ca_4", name: "BÆ¡n nÃ¢u", qty: "5 con", size: "1,5-1,8kg" },
      { id: "ca_5", name: "CÃ¡ máº·t quá»·", qty: "6 con", size: "1,7-2,2kg" },
      { id: "ca_6", name: "CÃ¡ lÄƒng", qty: "6 con", size: "3-4kg" },
      { id: "ca_7", name: "CÃ¡ bÃ² giÃ¡p", qty: "6 con", size: "2-2,5kg" },
      { id: "ca_8", name: "CÃ¡ táº§m", qty: "8 con", size: "2-3kg" },
      { id: "ca_9", name: "CÃ¡ chÃ¬nh hoa", qty: "2 con", size: "4-5kg" },
      { id: "ca_10", name: "CÃ¡ chÃ¬nh tráº¯ng", qty: "21 con", size: "1,2-1,5kg" },
    ]
  },
  {
    id: "oc",
    title: "á»c & Ngao SÃ²",
    color: "border-purple-200",
    bgHeader: "bg-purple-50/50",
    items: [
      { id: "oc_1", name: "Ná»¯ hoÃ ng", qty: "5 con", size: "1,6-2kg" },
      { id: "oc_2", name: "SÃ² dÆ°Æ¡ng", qty: "6 con", size: "1kg 4-5 con" },
      { id: "oc_3", name: "SÃ² bung", qty: "4 con", size: "8 láº¡ng 4 con" },
      { id: "oc_4", name: "VÃ²i voi canada", qty: "3 con", size: "0,8-1kg" },
      { id: "oc_5", name: "Tu hÃ i", qty: "LiÃªn há»‡", size: "" },
      { id: "oc_6", name: "á»c hÆ°Æ¡ng", qty: "LiÃªn há»‡", size: "" },
      { id: "oc_7", name: "BÃ o ngÆ°", qty: "200 con", size: "" },
    ]
  }
];

export type CommissionCategory = 'product' | 'booking_bill' | 'wine' | 'custom';

export interface ReceiptItem {
  id: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  isFood: boolean;
  category: 'food' | 'drink' | 'wine' | 'decor' | 'tax' | 'other';
  reason?: string;
}

export interface ReceiptScanResult {
  restaurantName?: string;
  billCode?: string;
  tableName?: string;
  date?: string;
  timeIn?: string;
  timeOut?: string;
  guestsCount?: number;
  discountAmount?: number;
  items: ReceiptItem[];
  totalReceipt: number;
  totalFood: number;
  totalExcluded: number;
  imageUrl?: string;
}

export interface CommissionEntry {
  id: string; // e.g. "CMS-20261020-1234"
  date: string; // "YYYY-MM-DD"
  time: string; // "HH:mm"
  staffName: string; // e.g. "NgÃ´ Nguyá»…n KhÃ¡nh Ly"
  category: CommissionCategory;
  productName?: string; // e.g. "CÃ¡ bÆ¡n", "Vang > 3tr", "BÃ n booking T2-T5"
  unitPriceOrReward: number; // VNÄ
  quantity: number; // Sá»‘ lÆ°á»£ng (con, chai, bÃ n...)
  billAmount?: number; // Tá»•ng bill gá»‘c náº¿u tÃ­nh % bill
  billPercent?: number; // 1% hoáº·c 2%
  billFoodAmount?: number; // Tá»•ng tiá»n Ä‘á»“ Äƒn thá»±c táº¿ Ä‘Æ°á»£c tÃ­nh hoa há»“ng
  billExcludedAmount?: number; // Tá»•ng tiá»n bia, rÆ°á»£u, decor, nÆ°á»›c, vat bá»‹ loáº¡i trá»«
  billItemsSummary?: string; // TÃ³m táº¯t danh sÃ¡ch mÃ³n Ä‘á»“ Äƒn Ä‘Ã£ bÃ³c tÃ¡ch
  billImageUrl?: string; // áº¢nh hÃ³a Ä‘Æ¡n Ä‘Ã­nh kÃ¨m (base64 thumbnail hoáº·c URL)
  totalReward: number; // Tá»•ng tiá»n thÆ°á»Ÿng nháº­n Ä‘Æ°á»£c (VNÄ)
  tableOrRoom?: string; // BÃ n / phÃ²ng phá»¥c vá»¥ (vd: "MÃ¢y 102", "BÃ n 14")
  note?: string; // Ghi chÃº thÃªm
  createdByName: string; // "GiÃ¡m SÃ¡t Tiáº¿n", "Quáº£n LÃ½ MÃ¢y"
  createdById: string; // "tiengs", "gshuy", "maybmt"
  createdAt: string; // ISO string
}

export interface CommissionProductReward {
  id: string;
  name: string;
  category: 'seafood' | 'meat' | 'wine';
  reward: number; // VNÄ
  unit: string;
}

export const CMS_STANDARD_PRODUCTS: CommissionProductReward[] = [
  { id: 'ca-bon', name: 'CÃ¡ bÆ¡n', category: 'seafood', reward: 100000, unit: 'con/pháº§n' },
  { id: 'mu-do', name: 'CÃ¡ mÃº Ä‘á»', category: 'seafood', reward: 50000, unit: 'con/pháº§n' },
  { id: 'mu-ni', name: 'MÃº ni', category: 'seafood', reward: 30000, unit: 'con/pháº§n' },
  { id: 'bo-bien', name: 'Bá» biá»ƒn', category: 'seafood', reward: 30000, unit: 'con/pháº§n' },
  { id: 'hum-uc', name: 'HÃ¹m Ãšc', category: 'seafood', reward: 100000, unit: 'con/pháº§n' },
  { id: 'hum-bong', name: 'HÃ¹m bÃ´ng', category: 'seafood', reward: 50000, unit: 'con/pháº§n' },
  { id: 'alaska', name: 'Alaska', category: 'seafood', reward: 100000, unit: 'con/pháº§n' },
  { id: 'tomahawk-wagyu', name: 'Tomahawk / Wagyu', category: 'meat', reward: 50000, unit: 'pháº§n' },
  { id: 'oc-nu-hoang', name: 'á»c ná»¯ hoÃ ng', category: 'seafood', reward: 50000, unit: 'con/pháº§n' },
  { id: 'voi-voi', name: 'VÃ²i voi', category: 'seafood', reward: 50000, unit: 'con/pháº§n' },
  { id: 'cua-hoang-de', name: 'Cua hoÃ ng Ä‘áº¿', category: 'seafood', reward: 100000, unit: 'con/pháº§n' },
];

export const CMS_WINE_PRODUCTS: CommissionProductReward[] = [
  { id: 'wine-over-3m', name: 'RÆ°á»£u Vang > 3.000.000 Ä‘/chai', category: 'wine', reward: 150000, unit: 'chai' },
  { id: 'wine-under-3m', name: 'RÆ°á»£u Vang â‰¤ 3.000.000 Ä‘/chai', category: 'wine', reward: 100000, unit: 'chai' },
];

export interface RestaurantStaff {
  stt: number;
  name: string;
  phone: string;
  role: string;
}

export const RESTAURANT_STAFF_LIST: RestaurantStaff[] = [
  { stt: 1, name: "LÃª Thá»‹ Thanh ThuÃ½", phone: "0338144180", role: "Phá»¥c vá»¥" },
  { stt: 2, name: "LÃª Thá»‹ Thuá»³ TrÃ¢m", phone: "0822240969", role: "Phá»¥c vá»¥" },
  { stt: 3, name: "LÆ°Æ¡ng Huyá»n Linh", phone: "0359517075", role: "Phá»¥c vá»¥" },
  { stt: 4, name: "Nguyá»…n Thá»‹ Thanh Mai", phone: "0933444225", role: "GiÃ¡m sÃ¡t" },
  { stt: 5, name: "NgÃ´ Nguyá»…n KhÃ¡nh Ly", phone: "0835198971", role: "Phá»¥c vá»¥" },
  { stt: 6, name: "NgÃ´ Nguyá»…n ThÃºy Vy", phone: "0328633427", role: "Captain" },
  { stt: 7, name: "Pháº¡m Thá»‹ Quá»³nh NhÆ°", phone: "0338217057", role: "Phá»¥c vá»¥" },
  { stt: 8, name: "Pháº¡m Tráº§n Má»¹ TÃ¢m", phone: "0947548919", role: "Thu ngÃ¢n" },
  { stt: 9, name: "TrÆ°Æ¡ng Ãnh Tuyáº¿t", phone: "0329960862", role: "Phá»¥c vá»¥" },
  { stt: 10, name: "Tráº§n Diá»‡u Xoan", phone: "0943439248", role: "Thu ngÃ¢n" },
  { stt: 11, name: "Tráº§n Thá»‹ BÃ­ch Loan", phone: "0813505008", role: "Phá»¥c vá»¥" },
  { stt: 12, name: "Tráº§n Thá»‹ PhÆ°Æ¡ng Linh", phone: "0347654452", role: "Phá»¥c vá»¥" },
  { stt: 15, name: "Tráº§n Thá»‹ ThÃ¹y Linh", phone: "0932497747", role: "NhÃ¢n viÃªn báº¿p" },
  { stt: 18, name: "BÃ¹i Thá»‹ Há»“ng ThÃºy", phone: "0398409429", role: "Lá»… tÃ¢n" },
  { stt: 20, name: "VÅ© Thá»‹ LÃ¢m Nhi", phone: "0964650510", role: "Lá»… tÃ¢n" },
  { stt: 21, name: "VÃµ Thá»‹ Ãnh Há»“ng", phone: "0898372482", role: "Phá»¥c vá»¥" },
  { stt: 22, name: "Nguyá»…n Thá»‹ Kim TrÃºc", phone: "0813432794", role: "Phá»¥c vá»¥" },
  { stt: 25, name: "ÄÃ o Thá»‹ Ngá»c Huyá»n", phone: "0965367186", role: "Phá»¥c vá»¥" },
  { stt: 26, name: "Pháº¡m Thá»‹ Kim Yáº¿n", phone: "0399509187", role: "Phá»¥c vá»¥" },
  { stt: 31, name: "ÄoÃ n Thá»‹ Nháº­t Ãnh", phone: "0965801826", role: "NhÃ¢n viÃªn" },
  { stt: 32, name: "Nguyá»…n Thá»‹ Ngá»c HÃ ", phone: "0877560735", role: "Phá»¥c vá»¥" },
  { stt: 33, name: "VÅ© Thá»‹ Tuyáº¿t Mai", phone: "0366889818", role: "Phá»¥c vá»¥" },
  { stt: 34, name: "LÃª Thá»‹ NhÆ° Quá»³nh", phone: "0949903324", role: "Lá»… tÃ¢n" },
  { stt: 35, name: "Nguyá»…n Thá»‹ LÃ ", phone: "0352200584", role: "Phá»¥c vá»¥" },
  { stt: 36, name: "ÄÃ o Thá»‹ Nga", phone: "0965501710", role: "Phá»¥c vá»¥" },
  { stt: 38, name: "Nguyá»…n Thá»‹ Ngá»c BÃ­ch", phone: "0795888186", role: "Phá»¥c vá»¥" },
  { stt: 40, name: "Nguyá»…n Thá»‹ Ngá»c CÃºc", phone: "0946613083", role: "Phá»¥c vá»¥" },
  { stt: 41, name: "BÃ¹i Thá»‹ Thanh Tuyá»n", phone: "0823648314", role: "Phá»¥c vá»¥" },
  { stt: 42, name: "LÃª Thá»‹ ThÃ¹y Trang", phone: "0926688188", role: "CSKH" },
  { stt: 43, name: "LÃª Nguyá»…n Anh Huy", phone: "", role: "GiÃ¡m sÃ¡t" },
  { stt: 44, name: "Äá»“ng VÄƒn Tiáº¿n", phone: "", role: "GiÃ¡m sÃ¡t" },
  { stt: 45, name: "Diá»…m Phá»‘ NÃºi", phone: "", role: "CTV" },
  { stt: 46, name: "Nguyá»…n Thá»‹ Lan Anh", phone: "", role: "GiÃ¡m sÃ¡t" },
  { stt: 47, name: "Khá»•ng VÄƒn Danh", phone: "", role: "Phá»¥c vá»¥" },
  { stt: 48, name: "Nguyá»…n Minh Äáº¡t", phone: "", role: "Phá»¥c vá»¥" },
];

export const defaultStaffCommissions: CommissionEntry[] = [];

export type UserRole = 'admin' | 'supervisor' | 'staff' | 'receptionist' | 'sale';

export interface AuthUser {
  id: string;
  name: string;
  role: UserRole;
}

// ---------------------------------------------------------------------------
// CSKH (CHÄ‚M SÃ“C KHÃCH HÃ€NG & HÃ“A ÄÆ N CHá»® - KHÃ”NG LÆ¯U áº¢NH)
// ---------------------------------------------------------------------------

export interface CustomerExcelVisit {
  d: string; // YYYY-MM-DD
  g?: number; // guestsCount
  r?: string; // room/space
  occ?: string; // occasion
  src?: string; // channel
  note?: string; // short note
}

export interface CustomerProfile {
  phone: string; // Normalized phone e.g. 0977815829 (key)
  name: string;
  isVIP?: boolean;
  source?: string;
  note?: string;
  excelVisits?: CustomerExcelVisit[];
  updatedAt?: string;
}

export interface CskhBillItem {
  n: string; // TÃªn mÃ³n
  q: number; // Sá»‘ lÆ°á»£ng
  p: number; // ÄÆ¡n giÃ¡
  t: number; // ThÃ nh tiá»n
  f?: boolean; // isFood
}

export interface CskhBill {
  id: string; // e.g. BILL-20261221-XXXX
  billCode?: string; // e.g. #L3VXY
  phone: string; // Normalized phone
  customerName: string;
  bookingId?: string;
  tableName?: string;
  date: string; // YYYY-MM-DD
  timeIn?: string;
  timeOut?: string;
  guestsCount?: number;
  items: CskhBillItem[];
  discountAmount?: number;
  totalAmount: number;
  note?: string;
  createdAt: string;
}

