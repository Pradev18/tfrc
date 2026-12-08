import type { Locale } from "@/lib/i18n/types";
import { DEFAULT_LOCALE, isLocale } from "@/lib/i18n/types";

export type BotLocale = Locale;

const en = {
  welcomeBody: [
    "Welcome to TFRC Wholesale Services! 🇶🇦",
    "",
    "Your one-stop destination for wholesale shopping.",
    "",
    "📦 5,000+ Products",
    "🛒 Easy Ordering",
    "🌐 English & Arabic Assistance",
    "",
    "How can we help you today?",
  ].join("\n"),
  btnExplore: "Explore Catalogues",
  btnQuickOrder: "Quick Order",
  btnMore: "More Options",
  listButtonOpen: "Open",
  cataloguesHeader: "Catalogues",
  cataloguesBody: "Choose a TFRC catalogue to browse categories and products.",
  cataloguesEmpty: "No public catalogues are available right now. Please try again later or contact support.",
  categoriesHeader: "Categories",
  categoriesBody: (catalogue: string) => `Categories in ${catalogue}. Choose one to see products.`,
  categoriesEmpty: "No categories with eligible products were found in this catalogue.",
  productsHeader: "Products",
  productsBody: (category: string) => `Eligible products in ${category}. Select a product for details.`,
  productsEmpty: "No eligible products are available in this category right now.",
  productDetail: (input: {
    name: string;
    code: string;
    price: string;
    availability: string;
    url: string;
  }) =>
    [
      input.name,
      `Item code: ${input.code}`,
      `Price: ${input.price}`,
      `Availability: ${input.availability}`,
      "",
      `View product: ${input.url}`,
      "",
      "Choose an option below.",
    ].join("\n"),
  btnAddCart: "Add to Cart",
  btnViewCart: "View Cart",
  qtyPrompt: "Send the quantity as a number (1–999), or choose a quick quantity below.",
  btnQty1: "Qty 1",
  btnQty5: "Qty 5",
  btnQty10: "Qty 10",
  addedToCart: (name: string, qty: number) => `Added ${qty} × ${name} to your cart.`,
  cartEmpty: "Your cart is empty. Browse catalogues or search to add products.",
  btnCheckout: "Checkout",
  btnClearCart: "Clear Cart",
  clearCartConfirm: "Clear your entire cart? This cannot be undone.",
  btnConfirmClear: "Yes, clear",
  btnKeepCart: "Keep cart",
  checkoutNamePrompt: "Checkout — please send your name (or company contact name).",
  checkoutLocalityPrompt: "Send your delivery locality/area in Qatar (or type Collection).",
  checkoutFulfillmentPrompt: "Prefer delivery or collection?",
  btnDelivery: "Delivery",
  btnCollection: "Collection",
  checkoutConfirmBody: (summary: string) =>
    [
      "Please confirm your inquiry (not a paid order yet):",
      "",
      summary,
      "",
      "Our sales team will review and follow up. No payment is taken in chat.",
    ].join("\n"),
  btnConfirmInquiry: "Confirm",
  btnEditDetails: "Edit details",
  btnEditCart: "Edit cart",
  btnCancelCheckout: "Cancel",
  checkoutSubmitted: (ref: string) =>
    [
      "Inquiry received by TFRC Wholesale.",
      `Reference: ${ref}`,
      "",
      "This is a sales inquiry / quotation request — not an order confirmation,",
      "payment receipt, or delivery booking.",
      "",
      "Send Menu to continue, or Support for help.",
    ].join("\n"),
  checkoutPriceChanged:
    "One or more prices changed. Open your cart, review the new prices, then checkout again.",
  checkoutIneligible:
    "Some items are no longer available for WhatsApp ordering. They were removed from checkout eligibility. Open your cart to review.",
  humanTakeoverActive:
    "A TFRC team member will assist you shortly. Automated shopping replies are paused. Send Menu after support ends, or wait for staff.",
  supportCreated:
    "Support request created. Automated replies are paused until staff finish helping you.",
  optOutAck: "You are unsubscribed from marketing messages. You can still shop and contact support.",
  productMissing: "That product is no longer available. Please choose another item or send Menu.",
  catalogueMissing: "That catalogue is unavailable. Please choose another option or send Menu.",
  categoryMissing: "That category is unavailable. Please choose another option or send Menu.",
  invalidSelection: "That option is no longer valid. Send Menu to start again.",
  searchPrompt: [
    "Quick Order search",
    "",
    "Send the product name, item code, SKU, or brand.",
    "Example: 110005860",
    "",
    "Send Menu to cancel.",
  ].join("\n"),
  searchResultsHeader: "Search results",
  searchResultsBody: (query: string, total: number) =>
    `Results for “${query}” (${total} eligible). Select a product, or send a new search.`,
  searchEmpty: [
    "No eligible products matched that search.",
    "Try another name or item code, or contact support from More Options.",
    "",
    "Send Menu for the main menu.",
  ].join("\n"),
  moreBody: [
    "More options:",
    "",
    "• Language / اللغة",
    "• Customer support",
    "• Search products",
    "• Previous inquiries / reorder",
    "",
    "Choose an option below, or send Menu.",
  ].join("\n"),
  btnLanguage: "Language",
  btnSupport: "Support",
  btnSearch: "Search",
  btnPreviousOrders: "Past inquiries",
  previousOrdersHeader: "Past inquiries",
  previousOrdersBody: "Select an inquiry to review eligible products and rebuild a new cart. Prices are recalculated. Nothing is submitted until you confirm checkout.",
  previousOrdersEmpty: "No previous WhatsApp inquiries were found for this conversation.",
  reorderAdded: (count: number) =>
    `Added ${count} currently eligible product(s) to a new cart. Review prices, then checkout when ready.`,
  reorderNoneEligible:
    "None of the products from that inquiry are currently available for WhatsApp ordering. Search or browse catalogues instead.",
  languageBody: "Choose your language / اختر اللغة:",
  btnEnglish: "English",
  btnArabic: "العربية",
  languageSet: "Language updated. How can we help you today?",
  supportBody: [
    "Customer support",
    "",
    "Reply here with your question and the TFRC team will assist you.",
    "Email: info@tfrcwholesale.com",
    "",
    "Send Menu to return to the main menu.",
  ].join("\n"),
  rowNext: "Next",
  rowPrev: "Previous",
  rowBack: "Back",
  rowMenu: "Main Menu",
  inStock: "In stock",
  outOfStock: "Check availability",
  productsLabel: (count: number) => `${count} products`,
} as const;

type BotCopy = {
  [K in keyof typeof en]: (typeof en)[K] extends string
    ? string
    : (typeof en)[K] extends (...args: infer A) => string
      ? (...args: A) => string
      : (typeof en)[K];
};

const arQA: BotCopy = {
  welcomeBody: [
    "مرحبًا بكم في خدمات TFRC للجملة! 🇶🇦",
    "",
    "وجهتكم الشاملة للتسوق بالجملة.",
    "",
    "📦 أكثر من 5,000 منتج",
    "🛒 طلب سهل",
    "🌐 مساعدة بالإنجليزية والعربية",
    "",
    "كيف يمكننا مساعدتكم اليوم؟",
  ].join("\n"),
  btnExplore: "استكشف الكتالوجات",
  btnQuickOrder: "طلب سريع",
  btnMore: "المزيد",
  listButtonOpen: "فتح",
  cataloguesHeader: "الكتالوجات",
  cataloguesBody: "اختر كتالوج TFRC لتصفح الفئات والمنتجات.",
  cataloguesEmpty: "لا توجد كتالوجات عامة متاحة الآن. حاول لاحقًا أو تواصل مع الدعم.",
  categoriesHeader: "الفئات",
  categoriesBody: (catalogue: string) => `فئات ${catalogue}. اختر فئة لعرض المنتجات.`,
  categoriesEmpty: "لا توجد فئات بمنتجات مؤهلة في هذا الكتالوج.",
  productsHeader: "المنتجات",
  productsBody: (category: string) => `منتجات مؤهلة في ${category}. اختر منتجًا للتفاصيل.`,
  productsEmpty: "لا توجد منتجات مؤهلة في هذه الفئة حاليًا.",
  productDetail: (input) =>
    [
      input.name,
      `رمز الصنف: ${input.code}`,
      `السعر: ${input.price}`,
      `التوفر: ${input.availability}`,
      "",
      `عرض المنتج: ${input.url}`,
      "",
      "اختر خيارًا أدناه.",
    ].join("\n"),
  btnAddCart: "أضف للسلة",
  btnViewCart: "عرض السلة",
  qtyPrompt: "أرسل الكمية كرقم (1–999)، أو اختر كمية سريعة أدناه.",
  btnQty1: "كمية 1",
  btnQty5: "كمية 5",
  btnQty10: "كمية 10",
  addedToCart: (name: string, qty: number) => `تمت إضافة ${qty} × ${name} إلى سلتك.`,
  cartEmpty: "سلتك فارغة. تصفح الكتالوجات أو ابحث لإضافة منتجات.",
  btnCheckout: "إتمام الطلب",
  btnClearCart: "إفراغ السلة",
  clearCartConfirm: "هل تريد إفراغ السلة بالكامل؟ لا يمكن التراجع.",
  btnConfirmClear: "نعم، إفراغ",
  btnKeepCart: "الإبقاء",
  checkoutNamePrompt: "إتمام الطلب — أرسل اسمك (أو اسم مسؤول التواصل).",
  checkoutLocalityPrompt: "أرسل منطقة التوصيل في قطر (أو اكتب استلام).",
  checkoutFulfillmentPrompt: "هل تفضل التوصيل أم الاستلام؟",
  btnDelivery: "توصيل",
  btnCollection: "استلام",
  checkoutConfirmBody: (summary: string) =>
    [
      "يرجى تأكيد طلب الاستفسار (ليس طلبًا مدفوعًا بعد):",
      "",
      summary,
      "",
      "سيراجع فريق المبيعات ويتواصل معك. لا يتم تحصيل الدفع عبر المحادثة.",
    ].join("\n"),
  btnConfirmInquiry: "تأكيد",
  btnEditDetails: "تعديل البيانات",
  btnEditCart: "تعديل السلة",
  btnCancelCheckout: "إلغاء",
  checkoutSubmitted: (ref: string) =>
    [
      "استلم TFRC Wholesale استفسارك.",
      `المرجع: ${ref}`,
      "",
      "هذا استفسار مبيعات / طلب عرض سعر — وليس تأكيد طلب،",
      "أو إيصال دفع، أو حجز توصيل.",
      "",
      "أرسل Menu للمتابعة، أو Support للمساعدة.",
    ].join("\n"),
  checkoutPriceChanged:
    "تغير سعر منتج أو أكثر. افتح السلة وراجع الأسعار ثم أعد إتمام الطلب.",
  checkoutIneligible:
    "بعض المنتجات لم تعد متاحة عبر واتساب. راجع سلتك.",
  humanTakeoverActive:
    "سيتواصل معك أحد أعضاء فريق TFRC قريبًا. تم إيقاف الردود الآلية مؤقتًا.",
  supportCreated:
    "تم إنشاء طلب الدعم. تم إيقاف الردود الآلية حتى انتهاء المساعدة.",
  optOutAck: "تم إلغاء اشتراكك في الرسائل التسويقية. يمكنك متابعة التسوق والدعم.",
  productMissing: "هذا المنتج لم يعد متاحًا. اختر منتجًا آخر أو أرسل Menu.",
  catalogueMissing: "هذا الكتالوج غير متاح. اختر خيارًا آخر أو أرسل Menu.",
  categoryMissing: "هذه الفئة غير متاحة. اختر خيارًا آخر أو أرسل Menu.",
  invalidSelection: "هذا الخيار لم يعد صالحًا. أرسل Menu للبدء من جديد.",
  searchPrompt: [
    "بحث الطلب السريع",
    "",
    "أرسل اسم المنتج أو رمز الصنف أو SKU أو العلامة التجارية.",
    "مثال: 110005860",
    "",
    "أرسل Menu للإلغاء.",
  ].join("\n"),
  searchResultsHeader: "نتائج البحث",
  searchResultsBody: (query: string, total: number) =>
    `نتائج “${query}” (${total} مؤهل). اختر منتجًا أو أرسل بحثًا جديدًا.`,
  searchEmpty: [
    "لا توجد منتجات مؤهلة مطابقة لهذا البحث.",
    "جرّب اسمًا أو رمز صنف آخر، أو تواصل مع الدعم من المزيد.",
    "",
    "أرسل Menu للقائمة الرئيسية.",
  ].join("\n"),
  moreBody: [
    "المزيد من الخيارات:",
    "",
    "• اللغة / Language",
    "• دعم العملاء",
    "• البحث عن المنتجات",
    "• الاستفسارات السابقة / إعادة الطلب",
    "",
    "اختر خيارًا أدناه، أو أرسل Menu.",
  ].join("\n"),
  btnLanguage: "اللغة",
  btnSupport: "الدعم",
  btnSearch: "بحث",
  btnPreviousOrders: "استفسارات سابقة",
  previousOrdersHeader: "استفسارات سابقة",
  previousOrdersBody:
    "اختر استفسارًا لمراجعة المنتجات المؤهلة وإعادة بناء سلة جديدة. تُعاد حساب الأسعار. لن يُرسل شيء حتى تؤكد إتمام الطلب.",
  previousOrdersEmpty: "لا توجد استفسارات واتساب سابقة مرتبطة بهذه المحادثة.",
  reorderAdded: (count: number) =>
    `تمت إضافة ${count} منتجًا مؤهلًا حاليًا إلى سلة جديدة. راجع الأسعار ثم أكمل الطلب عند الجاهزية.`,
  reorderNoneEligible:
    "لا تتوفر منتجات ذلك الاستفسار حاليًا عبر واتساب. ابحث أو تصفح الكتالوجات.",
  languageBody: "اختر اللغة / Choose your language:",
  btnEnglish: "English",
  btnArabic: "العربية",
  languageSet: "تم تحديث اللغة. كيف يمكننا مساعدتكم اليوم؟",
  supportBody: [
    "دعم العملاء",
    "",
    "رد هنا بسؤالك وسيساعدك فريق TFRC.",
    "البريد: info@tfrcwholesale.com",
    "",
    "أرسل Menu للعودة إلى القائمة الرئيسية.",
  ].join("\n"),
  rowNext: "التالي",
  rowPrev: "السابق",
  rowBack: "رجوع",
  rowMenu: "القائمة",
  inStock: "متوفر",
  outOfStock: "تحقق من التوفر",
  productsLabel: (count: number) => `${count} منتج`,
};

const dictionaries = { en, "ar-QA": arQA } as const;

export function resolveBotLocale(value: string | null | undefined): BotLocale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export function botCopy(locale: BotLocale | string | null | undefined) {
  return dictionaries[resolveBotLocale(locale)];
}

export const WELCOME_BODY = en.welcomeBody;
export const WELCOME_BUTTONS = [
  { id: "explore_catalogues", title: en.btnExplore },
  { id: "quick_order", title: en.btnQuickOrder },
  { id: "more_options", title: en.btnMore },
] as const;
