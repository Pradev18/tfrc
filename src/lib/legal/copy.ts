import type { Locale } from "@/lib/i18n/types";
import { PLATFORM } from "@/lib/environments";

export const LEGAL_PAGE_IDS = ["privacy", "terms", "deletion"] as const;
export type LegalPageId = (typeof LEGAL_PAGE_IDS)[number];

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
}

export interface LegalPageCopy {
  title: string;
  updated: string;
  sections: LegalSection[];
}

const EMAIL = PLATFORM.email;
const NAME = PLATFORM.fullName;

const en: Record<LegalPageId, LegalPageCopy> = {
  privacy: {
    title: "Privacy policy",
    updated: "8 December 2026",
    sections: [
      {
        id: "who",
        heading: "Who this page describes",
        paragraphs: [
          `This page describes how ${NAME} handles information when you use tfrcwholesale.com and when you contact the business on WhatsApp. The published contact email is ${EMAIL}. The WhatsApp number is the one shown on the Contact page and in the site footer.`,
          "The website does not publish a street address or a commercial-registration number. Those details are not invented here.",
        ],
      },
      {
        id: "browsing",
        heading: "Website visits",
        paragraphs: [
          "You can browse the catalogues without creating a customer account. There is no shopper login.",
          "The site records a page view for a page once per browser session. That record can include the page address, the referring page, the language reported by the browser, the viewport size, a session identifier stored in this browser, the browser user agent, the IP address, and, when the lookup succeeds, an approximate location (city, region, country, and timezone).",
        ],
      },
      {
        id: "contact",
        heading: "Names and contact details",
        paragraphs: [
          "The cart asks for your name and WhatsApp number, and both are optional. If you enter them, they are saved in this browser and sent with later activity from the same browser, including page views.",
          "You can remove that saved name and number by clearing this site's data in your browser. That does not delete a copy already stored on the server.",
        ],
      },
      {
        id: "orders",
        heading: "Order inquiries",
        paragraphs: [
          "The site does not take payment and does not create a paid order. Adding a product to the cart, or sending WhatsApp, creates an inquiry.",
          "An inquiry can include the catalogue name, product name, item code or page slug, size or option, quantity, currency (QAR where shown), the estimated total, and the WhatsApp message text prepared for you to send.",
          "Events stored for this activity include page views, add to cart, remove from cart, cart checkout, and WhatsApp clicks from the product, catalogue, and order bars.",
        ],
      },
      {
        id: "whatsapp",
        heading: "WhatsApp conversations",
        paragraphs: [
          "Ordering opens WhatsApp, either in the app or on WhatsApp's website, with a message already written. You send that message yourself. TFRC then sees it in WhatsApp.",
          "The website also stores a copy of the inquiry, including the message text and the WhatsApp link, so staff can see what was requested.",
          "Messages you exchange after that stay in WhatsApp. This website does not automatically copy every later chat message into the catalogue database.",
        ],
      },
      {
        id: "cloud-api",
        heading: "Meta WhatsApp Cloud API",
        paragraphs: [
          "The website has a server address Meta can call for the WhatsApp Cloud API. When a message arrives that way, Meta sends the business account identifier, the phone number identifier, the sender's WhatsApp number, the message identifier, and the message content (text or a selected reply button).",
          "Those notifications are checked with Meta's signature before they are accepted. The website does not use them to log into your WhatsApp account.",
        ],
      },
      {
        id: "automation",
        heading: "Automated WhatsApp replies",
        paragraphs: [
          "Automatic replies are not part of the current customer ordering flow. You order by sending a WhatsApp message, which a person at TFRC reads.",
          "The software can send a welcome message and three reply buttons (catalogue, quick order, and more options) through Meta, but only if TFRC switches that feature on and only for numbers TFRC has allowed. That feature is not offered to customers today. A button reply would not confirm a price, stock, payment, or delivery.",
        ],
      },
      {
        id: "providers",
        heading: "Hosting, database, and service providers",
        paragraphs: [
          "The website application is hosted on Hostinger. Catalogue data, staff logins, and customer inquiry records are stored in a PostgreSQL database hosted by Neon.",
          "Product and brand images may be stored on Cloudflare R2 when that storage is configured. Otherwise images are stored with the site.",
          "WhatsApp click-to-chat is provided by Meta (WhatsApp). If a Meta Pixel identifier is configured, the site can send browsing and cart events to Meta for advertising measurement. If no pixel identifier is set, that code does not send events.",
        ],
      },
      {
        id: "sharing",
        heading: "Sharing",
        paragraphs: [
          "Customer inquiries are shown to signed-in TFRC staff. They are not sold as a mailing list. The site has no public shopper directory.",
          "Information is processed by the providers above only so the site, the database, image storage, and WhatsApp can function. A message you send in WhatsApp is also held by Meta under WhatsApp's own terms.",
        ],
      },
      {
        id: "security",
        heading: "Security",
        paragraphs: [
          "The public site is served over HTTPS. The staff area requires a login. Inquiry records are not shown on the public catalogue.",
          "This page does not claim a security certification, a particular encryption product, or that unauthorised access is impossible.",
        ],
      },
      {
        id: "retention",
        heading: "Retention",
        paragraphs: [
          "TFRC has not published a fixed number of days or years for keeping inquiry records. They remain in the database until TFRC deletes them or completes a deletion request.",
          "Some records may need to be kept for accounting, security, or a dispute. Which records, and for how long, has not been published and has to be confirmed by the business owner.",
        ],
      },
      {
        id: "marketing",
        heading: "Marketing and opting out",
        paragraphs: [
          "There is no email newsletter signup and no separate marketing tick-box on the cart. The optional name and phone are there so a WhatsApp inquiry can be tied to the person who sent it.",
          `If you do not want TFRC to contact you again about products, write to ${EMAIL} or send a WhatsApp message from the Contact page and say so. There is no separate unsubscribe link.`,
          "You can clear this site's saved name, phone, and session identifier in your browser. Ad preferences for Meta, when the pixel is in use, are controlled in Meta's own settings.",
        ],
      },
      {
        id: "rights",
        heading: "Access, correction, and deletion",
        paragraphs: [
          `You can ask TFRC what customer information it holds about you, ask for a correction, or ask for deletion. Use ${EMAIL} or the WhatsApp number on the Contact page. The steps for deletion are on the data-deletion page.`,
          "This page does not state that a particular privacy law has been formally assessed.",
        ],
      },
    ],
  },
  terms: {
    title: "Terms of service",
    updated: "8 December 2026",
    sections: [
      {
        id: "catalogue",
        heading: "Using the catalogues",
        paragraphs: [
          `${NAME} publishes wholesale catalogues on tfrcwholesale.com. You may browse them and send a product inquiry. You do not need a customer account.`,
          "Catalogue photos, names, and text are for shopping with TFRC. Do not copy the catalogues to run another shop.",
        ],
      },
      {
        id: "availability",
        heading: "Product availability",
        paragraphs: [
          "A product shown on the site, including one marked in stock, still has to be confirmed by TFRC. Some products are labelled so that you check availability.",
          "Sending a WhatsApp message does not reserve stock.",
        ],
      },
      {
        id: "pricing",
        heading: "Prices",
        paragraphs: [
          "Prices shown on a product are the prices placed in your inquiry. The cart calls the combined amount an estimated total. Currency is QAR where the site shows QAR.",
          "An inquiry is not an invoice and not a completed sale. TFRC confirms the price when it replies. This page does not add a discount rule or a price-match rule.",
        ],
      },
      {
        id: "orders",
        heading: "Order inquiries",
        paragraphs: [
          "The website does not take payment. You select products, and WhatsApp opens with a message you send. That message is a request for TFRC to review.",
          "A request is not accepted until TFRC confirms it in the conversation. Choosing a size or quantity, or tapping a WhatsApp button, does not create that confirmation.",
        ],
      },
      {
        id: "delivery",
        heading: "Payment, delivery, and returns",
        paragraphs: [
          "Payment, delivery area, delivery timing, and returns are not fixed on this website. They are discussed with TFRC in the WhatsApp conversation.",
          "This page does not promise a delivery date, a delivery fee, a refund period, or a payment method. The business owner has to confirm those terms separately.",
        ],
      },
      {
        id: "responsibilities",
        heading: "Your responsibilities",
        paragraphs: [
          "Check the product, size or option, and quantity before you send WhatsApp. Use a phone number on which TFRC can reply.",
          "Do not misuse the site, attempt to access the staff area without permission, or send inquiries you do not intend to discuss.",
        ],
      },
      {
        id: "staff",
        heading: "Staff access",
        paragraphs: [
          "The admin area is for TFRC staff. Shoppers do not receive a password. Staff sign-in rules are separate from these shopping terms.",
        ],
      },
    ],
  },
  deletion: {
    title: "Data deletion",
    updated: "8 December 2026",
    sections: [
      {
        id: "what",
        heading: "What you can ask to be deleted",
        paragraphs: [
          "You can ask TFRC to delete customer information the website stored about you. That includes inquiry records: name, WhatsApp number, session identifier, page activity, and the product inquiry and WhatsApp message text saved with them.",
          "Clearing this site's data in your browser removes the name, phone, and session identifier stored on your device. It does not remove the server copy.",
        ],
      },
      {
        id: "how",
        heading: "How to request deletion",
        paragraphs: [
          `Email ${EMAIL}, or open WhatsApp from the Contact page and message the number published there. Those are the contact channels this website already uses. There is no deletion button and no customer password.`,
          "Say that you want your customer information deleted. Include the phone number and name you used, the catalogue if you remember it, and an approximate date.",
        ],
      },
      {
        id: "verify",
        heading: "Confirming it is your information",
        paragraphs: [
          "TFRC may ask you to reply from the same WhatsApp number, or to confirm a detail that appears on the inquiry, before deleting it. This is so another person cannot delete your inquiry.",
          "TFRC does not ask you to send a shopping password. The site does not give shoppers one. The business owner still needs to confirm what extra proof, if any, staff should accept.",
        ],
      },
      {
        id: "whatsapp-copy",
        heading: "WhatsApp and Meta copies",
        paragraphs: [
          "Deleting the website record does not delete the chat stored in WhatsApp on your phone, or the copy Meta holds for the WhatsApp business account. You can delete the chat in WhatsApp yourself. Ask TFRC if you also want the business to remove the conversation from its WhatsApp tools.",
          "Automatic WhatsApp replies are not part of the current ordering flow, so there is no separate bot profile to delete for customers.",
        ],
      },
      {
        id: "exceptions",
        heading: "What may be kept",
        paragraphs: [
          "TFRC may keep a record it needs for accounting, security, fraud prevention, or a dispute. A fixed retention period has not been published. The business owner has to confirm which records stay and for how long.",
          "Staff logins, catalogue products, and internal office reports are not deleted by a shopper request. If your name was typed into an internal staff report, say so in the request. Whether that report is deleted has to be confirmed by the business.",
          "This page does not promise a reply within a set number of days.",
        ],
      },
    ],
  },
};

const ar: Record<LegalPageId, LegalPageCopy> = {
  privacy: {
    title: "سياسة الخصوصية",
    updated: "٨ ديسمبر ٢٠٢٦",
    sections: [
      {
        id: "who",
        heading: "عن هذه الصفحة",
        paragraphs: [
          `توضح هذه الصفحة كيف تتعامل ${NAME} مع المعلومات عند استخدام tfrcwholesale.com وعند التواصل عبر واتساب. البريد المنشور هو ${EMAIL}. رقم واتساب هو الرقم الظاهر في صفحة اتصل بنا وفي تذييل الموقع.`,
          "الموقع لا ينشر عنوان شارع ولا رقم سجل تجاري. لا نضع هنا بيانات لم تُنشر.",
        ],
      },
      {
        id: "browsing",
        heading: "زيارة الموقع",
        paragraphs: [
          "يمكنك تصفح الكتالوجات دون إنشاء حساب للزبون. لا يوجد تسجيل دخول للمتسوق.",
          "يسجّل الموقع مشاهدة الصفحة مرة واحدة في كل جلسة للمتصفح. قد يشمل السجل عنوان الصفحة، والصفحة المُحيلَة، ولغة المتصفح، وحجم الشاشة، ومعرّف جلسة يُحفظ في هذا المتصفح، ووكيل المتصفح، وعنوان IP، وعند نجاح الاستعلام موقعًا تقريبيًا (المدينة والمنطقة والدولة والمنطقة الزمنية).",
        ],
      },
      {
        id: "contact",
        heading: "الاسم وبيانات الاتصال",
        paragraphs: [
          "تطلب السلة الاسم ورقم واتساب، وكلاهما اختياري. إذا أدخلتهما يُحفظان في هذا المتصفح ويُرسلان مع النشاط اللاحق من المتصفح نفسه، بما في ذلك مشاهدات الصفحات.",
          "يمكنك إزالة الاسم والرقم المحفوظين بمسح بيانات هذا الموقع من المتصفح. ذلك لا يحذف النسخة المحفوظة على الخادم.",
        ],
      },
      {
        id: "orders",
        heading: "استفسارات الطلب",
        paragraphs: [
          "الموقع لا يقبض مدفوعات ولا ينشئ طلبًا مدفوعًا. إضافة منتج إلى السلة أو إرسال واتساب ينشئ استفسارًا.",
          "قد يشمل الاستفسار اسم الكتالوج، واسم المنتج، ورمز الصنف أو عنوان الصفحة، والمقاس أو الخيار، والكمية، والعملة (ريال قطري حيث يظهر)، والإجمالي التقديري، ونص رسالة واتساب المعدّة للإرسال.",
          "الأحداث المحفوظة تشمل مشاهدة الصفحة، والإضافة إلى السلة، والإزالة منها، وإتمام السلة، ونقرات واتساب من المنتج والكتالوج وأشرطة الطلب.",
        ],
      },
      {
        id: "whatsapp",
        heading: "محادثات واتساب",
        paragraphs: [
          "الطلب يفتح واتساب، في التطبيق أو في موقع واتساب، مع رسالة مكتوبة مسبقًا. أنت ترسل الرسالة. ثم تراها TFRC في واتساب.",
          "يحتفظ الموقع أيضًا بنسخة من الاستفسار، بما في ذلك نص الرسالة ورابط واتساب، ليراه الموظفون.",
          "الرسائل اللاحقة تبقى في واتساب. هذا الموقع لا ينسخ تلقائيًا كل رسالة لاحقة إلى قاعدة الكتالوج.",
        ],
      },
      {
        id: "cloud-api",
        heading: "واجهة واتساب السحابية من ميتا",
        paragraphs: [
          "للموقع عنوان خادم يمكن لميتا استدعاؤه لواجهة واتساب السحابية. عند وصول رسالة بهذه الطريقة ترسل ميتا معرّف حساب النشاط، ومعرّف رقم الهاتف، ورقم واتساب المُرسِل، ومعرّف الرسالة، ومحتواها (نص أو زر رد).",
          "يُفحص التوقيع القادم من ميتا قبل قبول الإشعار. الموقع لا يستخدم ذلك لتسجيل الدخول إلى حساب واتساب الخاص بك.",
        ],
      },
      {
        id: "automation",
        heading: "الردود الآلية على واتساب",
        paragraphs: [
          "الردود الآلية ليست جزءًا من طريقة الطلب الحالية. الطلب يتم بإرسال رسالة واتساب يقرأها شخص لدى TFRC.",
          "يمكن للبرنامج إرسال رسالة ترحيب وثلاثة أزرار (الكتالوج، والطلب السريع، والمزيد) عبر ميتا، فقط إذا فعّلت TFRC ذلك وفقط للأرقام التي تسمح بها. هذه الميزة غير متاحة للزبائن اليوم. الضغط على زر لا يؤكد سعرًا ولا توفرًا ولا دفعًا ولا توصيلًا.",
        ],
      },
      {
        id: "providers",
        heading: "الاستضافة وقاعدة البيانات ومقدمو الخدمة",
        paragraphs: [
          "تطبيق الموقع مستضاف على Hostinger. بيانات الكتالوج وتسجيل الموظفين وسجلات استفسارات الزبائن محفوظة في قاعدة PostgreSQL لدى Neon.",
          "قد تُحفظ صور المنتجات والعلامات على Cloudflare R2 عند إعداد ذلك التخزين. وإلا تُحفظ الصور مع الموقع.",
          "فتح واتساب يتم عبر ميتا (واتساب). إذا ضُبط معرّف Meta Pixel يمكن للموقع إرسال أحداث التصفح والسلة إلى ميتا لقياس الإعلانات. إذا لم يُضبط المعرّف فذلك الرمز لا يرسل أحداثًا.",
        ],
      },
      {
        id: "sharing",
        heading: "المشاركة",
        paragraphs: [
          "استفسارات الزبائن تظهر للموظفين بعد تسجيل الدخول. لا تُباع كقائمة بريدية. لا يوجد دليل عام للمتسوقين.",
          "تعالج الجهات أعلاه المعلومات لتشغيل الموقع وقاعدة البيانات وتخزين الصور وواتساب. الرسالة التي ترسلها في واتساب تحتفظ بها ميتا أيضًا وفق شروط واتساب.",
        ],
      },
      {
        id: "security",
        heading: "الأمان",
        paragraphs: [
          "يُقدَّم الموقع العام عبر HTTPS. منطقة الموظفين تتطلب تسجيل دخول. سجلات الاستفسار لا تُعرض في الكتالوج العام.",
          "هذه الصفحة لا تدّعي شهادة أمن ولا منتج تشفير بعينه ولا أن الوصول غير المصرح به مستحيل.",
        ],
      },
      {
        id: "retention",
        heading: "الاحتفاظ",
        paragraphs: [
          "لم تنشر TFRC عدد أيام أو سنوات محددًا للاحتفاظ بسجلات الاستفسار. تبقى في قاعدة البيانات حتى تحذفها TFRC أو تنفّذ طلب حذف.",
          "قد يلزم الإبقاء على بعض السجلات للمحاسبة أو الأمان أو نزاع. أي السجلات، ولأي مدة، لم يُنشر ويحتاج تأكيد صاحب النشاط.",
        ],
      },
      {
        id: "marketing",
        heading: "التسويق وإيقاف التواصل",
        paragraphs: [
          "لا يوجد اشتراك في نشرة بريدية ولا مربع موافقة تسويقية منفصل في السلة. الاسم والهاتف الاختياريان لربط استفسار واتساب بصاحبه.",
          `إذا لم ترد أن تتواصل TFRC معك لاحقًا بخصوص المنتجات، اكتب إلى ${EMAIL} أو أرسل رسالة واتساب من صفحة اتصل بنا واذكر ذلك. لا يوجد رابط إلغاء اشتراك منفصل.`,
          "يمكنك مسح الاسم والهاتف ومعرّف الجلسة المحفوظة لهذا الموقع من المتصفح. تفضيلات إعلانات ميتا، عند استخدام البكسل، تُدار من إعدادات ميتا.",
        ],
      },
      {
        id: "rights",
        heading: "الاطلاع والتصحيح والحذف",
        paragraphs: [
          `يمكنك أن تطلب من TFRC ما تحتفظ به من معلومات الزبون عنك، أو تصحيحها، أو حذفها. استخدم ${EMAIL} أو رقم واتساب في صفحة اتصل بنا. خطوات الحذف في صفحة حذف البيانات.`,
          "هذه الصفحة لا تقول إن قانون خصوصية بعينه قد خضع لتقييم رسمي.",
        ],
      },
    ],
  },
  terms: {
    title: "شروط الخدمة",
    updated: "٨ ديسمبر ٢٠٢٦",
    sections: [
      {
        id: "catalogue",
        heading: "استخدام الكتالوجات",
        paragraphs: [
          `تنشر ${NAME} كتالوجات الجملة على tfrcwholesale.com. يمكنك تصفحها وإرسال استفسار عن منتج. لا تحتاج حساب زبون.`,
          "صور الكتالوج والأسماء والنصوص للشراء من TFRC. لا تنسخ الكتالوجات لتشغيل متجر آخر.",
        ],
      },
      {
        id: "availability",
        heading: "توفر المنتجات",
        paragraphs: [
          "المنتج الظاهر في الموقع، بما في ذلك ما وُصف بأنه متوفر، يبقى بحاجة إلى تأكيد من TFRC. بعض المنتجات تطلب منك التحقق من التوفر.",
          "إرسال رسالة واتساب لا يحجز المخزون.",
        ],
      },
      {
        id: "pricing",
        heading: "الأسعار",
        paragraphs: [
          "الأسعار الظاهرة على المنتج هي الأسعار التي تدخل في استفسارك. السلة تسمّي المجموع إجماليًا تقديريًا. العملة ريال قطري حيث يظهر الموقع ذلك.",
          "الاستفسار ليس فاتورة ولا بيعًا مكتملًا. تؤكد TFRC السعر عند الرد. هذه الصفحة لا تضيف قاعدة خصم ولا مطابقة أسعار.",
        ],
      },
      {
        id: "orders",
        heading: "استفسارات الطلب",
        paragraphs: [
          "الموقع لا يقبض مدفوعات. تختار المنتجات، ويفتح واتساب برسالة ترسلها أنت. تلك الرسالة طلب لمراجعة TFRC.",
          "لا يُقبل الطلب حتى تؤكده TFRC في المحادثة. اختيار المقاس أو الكمية أو الضغط على زر واتساب لا ينشئ ذلك التأكيد.",
        ],
      },
      {
        id: "delivery",
        heading: "الدفع والتوصيل والإرجاع",
        paragraphs: [
          "طريقة الدفع ونطاق التوصيل ووقته والإرجاع غير مثبتة في هذا الموقع. تُناقش مع TFRC في محادثة واتساب.",
          "هذه الصفحة لا تعد بتاريخ توصيل ولا برسوم توصيل ولا بمدة استرداد ولا بطريقة دفع. على صاحب النشاط تأكيد تلك الشروط بشكل منفصل.",
        ],
      },
      {
        id: "responsibilities",
        heading: "مسؤولياتك",
        paragraphs: [
          "راجع المنتج والمقاس أو الخيار والكمية قبل إرسال واتساب. استخدم رقمًا تستطيع TFRC الرد عليه.",
          "لا تسيء استخدام الموقع، ولا تحاول دخول منطقة الموظفين دون إذن، ولا ترسل استفسارات لا تنوي مناقشتها.",
        ],
      },
      {
        id: "staff",
        heading: "دخول الموظفين",
        paragraphs: [
          "منطقة الإدارة لموظفي TFRC. المتسوق لا يحصل على كلمة مرور. قواعد دخول الموظفين منفصلة عن شروط التسوق هذه.",
        ],
      },
    ],
  },
  deletion: {
    title: "حذف البيانات",
    updated: "٨ ديسمبر ٢٠٢٦",
    sections: [
      {
        id: "what",
        heading: "ما الذي يمكن طلب حذفه",
        paragraphs: [
          "يمكنك أن تطلب من TFRC حذف معلومات الزبون التي حفظها الموقع عنك. يشمل ذلك سجلات الاستفسار: الاسم، ورقم واتساب، ومعرّف الجلسة، ونشاط الصفحات، واستفسار المنتج ونص رسالة واتساب المحفوظ معهما.",
          "مسح بيانات هذا الموقع من المتصفح يزيل الاسم والهاتف ومعرّف الجلسة من جهازك. لا يزيل نسخة الخادم.",
        ],
      },
      {
        id: "how",
        heading: "كيف تطلب الحذف",
        paragraphs: [
          `راسل ${EMAIL}، أو افتح واتساب من صفحة اتصل بنا وأرسل إلى الرقم المنشور هناك. هاتان قناتان يستخدمهما الموقع بالفعل. لا يوجد زر حذف ولا كلمة مرور للزبون.`,
          "اذكر أنك تريد حذف معلومات الزبون. أدخل رقم الهاتف والاسم اللذين استخدمتهما، والكتالوج إن تذكرته، وتاريخًا تقريبيًا.",
        ],
      },
      {
        id: "verify",
        heading: "التأكد أنها معلوماتك",
        paragraphs: [
          "قد تطلب TFRC الرد من رقم واتساب نفسه، أو تأكيد تفصيل ظاهر في الاستفسار، قبل الحذف. ذلك حتى لا يحذف شخص آخر استفسارك.",
          "لا تطلب TFRC كلمة مرور تسوق. الموقع لا يعطي المتسوق كلمة مرور. ما زال على صاحب النشاط تأكيد أي إثبات إضافي يقبله الموظفون.",
        ],
      },
      {
        id: "whatsapp-copy",
        heading: "نسخ واتساب وميتا",
        paragraphs: [
          "حذف سجل الموقع لا يحذف المحادثة المحفوظة في واتساب على هاتفك، ولا النسخة التي تحتفظ بها ميتا لحساب واتساب التجاري. يمكنك حذف المحادثة داخل واتساب. اطلب من TFRC إن أردت أيضًا إزالة المحادثة من أدوات واتساب الخاصة بالنشاط.",
          "الردود الآلية ليست جزءًا من طريقة الطلب الحالية، لذلك لا يوجد ملف بوت منفصل لحذفه للزبائن.",
        ],
      },
      {
        id: "exceptions",
        heading: "ما قد يُبقى",
        paragraphs: [
          "قد تبقي TFRC سجلًا تحتاجه للمحاسبة أو الأمان أو منع الاحتيال أو نزاع. لم تُنشر مدة احتفاظ ثابتة. على صاحب النشاط تأكيد أي السجلات تبقى ولأي مدة.",
          "تسجيلات الموظفين ومنتجات الكتالوج وتقارير المكتب الداخلية لا تُحذف بطلب متسوق. إذا كُتب اسمك في تقرير داخلي للموظفين فاذكر ذلك في الطلب. هل يُحذف ذلك التقرير يحتاج تأكيد النشاط.",
          "هذه الصفحة لا تعد بالرد خلال عدد محدد من الأيام.",
        ],
      },
    ],
  },
};

const copyByLocale: Record<Locale, Record<LegalPageId, LegalPageCopy>> = {
  en,
  "ar-QA": ar,
};

export function getLegalPage(locale: Locale, page: LegalPageId): LegalPageCopy {
  return copyByLocale[locale]?.[page] ?? en[page];
}

export function legalSectionIds(page: LegalPageId): string[] {
  return en[page].sections.map((section) => section.id);
}
