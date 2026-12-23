// Tamil interface text (தமிழ்).
// Every key here must also exist in en.js. A missing key falls back to English.
const ta = {
  // Language switcher
  "language.label": "மொழி",

  // Sidebar navigation
  "nav.dashboard": "டாஷ்போர்டு",
  "nav.billing": "பில்லிங்",
  "nav.products": "பொருட்கள்",
  "nav.stock": "இருப்பு",
  "nav.sales": "விற்பனை வரலாறு",
  "nav.returns": "திரும்பப் பெறுதல்",
  "nav.reports": "அறிக்கைகள்",
  "nav.settings": "அமைப்புகள்",

  // Layout (sidebar and top bar)
  "layout.openMenu": "மெனுவைத் திற",
  "layout.closeMenu": "மெனுவை மூடு",
  "layout.mainNavigation": "முதன்மை வழிசெலுத்தல்",
  "layout.defaultUserName": "பயனர்",

  // Roles (display text only; the stored role value never changes)
  "role.owner": "உரிமையாளர்",
  "role.cashier": "காசாளர்",

  // Sign out
  "auth.signOut": "வெளியேறு",
  "auth.signingOut": "வெளியேறுகிறது...",
  // Login page
  "login.brandHeadline":
    "உங்கள் கடைக்கான பில்லிங்கும் இருப்பு நிர்வாகமும், எளிமையாக.",
  "login.brandPoint1": "GST அல்லது GST இல்லாத இன்வாய்ஸ்களுடன் விரைவான பில்லிங்",
  "login.brandPoint2": "அளவு மற்றும் நிறம் வாரியாக இருப்பு கண்காணிப்பு",
  "login.brandPoint3": "தினசரி மற்றும் மாதாந்திர விற்பனை அறிக்கைகள்",
  "login.brandFooter": "கடை பில்லிங் & இருப்பு மேலாண்மை",
  "login.welcome": "மீண்டும் வரவேற்கிறோம்",
  "login.subtitle": "உங்கள் Clothify கணக்கில் உள்நுழையவும்",
  "login.email": "மின்னஞ்சல்",
  "login.password": "கடவுச்சொல்",
  "login.passwordPlaceholder": "உங்கள் கடவுச்சொல்லை உள்ளிடவும்",
  "login.showPassword": "கடவுச்சொல்லைக் காட்டு",
  "login.hidePassword": "கடவுச்சொல்லை மறை",
  "login.signIn": "உள்நுழை",
  "login.signingIn": "உள்நுழைகிறது...",
  "login.help":
    "கடவுச்சொல்லை மறந்துவிட்டீர்களா அல்லது கணக்கு தேவையா? கடை உரிமையாளரைத் தொடர்பு கொள்ளவும்.",
  "login.loading": "ஏற்றுகிறது",

  // Login errors
  "login.error.missingFields":
    "உங்கள் மின்னஞ்சல் மற்றும் கடவுச்சொல் இரண்டையும் உள்ளிடவும்.",
  "login.error.invalidCredentials":
    "மின்னஞ்சல் அல்லது கடவுச்சொல் தவறானது. மீண்டும் முயற்சிக்கவும்.",
  "login.error.emailNotConfirmed":
    "இந்தக் கணக்கின் மின்னஞ்சல் இன்னும் உறுதிப்படுத்தப்படவில்லை. கடை உரிமையாளரைத் தொடர்பு கொள்ளவும்.",
  "login.error.rateLimit":
    "அதிக முயற்சிகள் செய்யப்பட்டுள்ளன. ஒரு நிமிடம் காத்திருந்து மீண்டும் முயற்சிக்கவும்.",
  "login.error.network":
    "சேவையகத்தை அடைய முடியவில்லை. உங்கள் இணைய இணைப்பைச் சரிபார்க்கவும்.",
  "login.error.generic":
    "உள்நுழையும்போது ஏதோ தவறு ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.",
  "login.error.profileLoad":
    "உங்கள் கணக்கு விவரங்களை ஏற்ற முடியவில்லை. உங்கள் இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.",
  "login.error.notSetUp":
    "உங்கள் கணக்கு இன்னும் அமைக்கப்படவில்லை. கடை உரிமையாளரைத் தொடர்பு கொள்ளவும்.",
  "login.error.deactivated":
    "இந்தக் கணக்கு செயலிழக்கச் செய்யப்பட்டுள்ளது. கடை உரிமையாளரைத் தொடர்பு கொள்ளவும்.",
  // Settings page
  "settings.title": "அமைப்புகள்",
  "settings.tab.shop": "கடை விவரங்கள்",
  "settings.tab.billing": "GST & பில்லிங்",
  "settings.tab.staff": "பணியாளர் மேலாண்மை",
  "settings.tab.account": "கணக்கு",
  "settings.shopDetails": "கடை விவரங்கள்",
  // ===== Settings (expanded) =====
  "settings.subtitle":
    "கடை விவரங்கள், GST மற்றும் பில்லிங் விதிகள், பணியாளர்கள், உங்கள் கணக்கு.",
  "settings.problems": "இந்தச் சிக்கல்களைச் சரிசெய்யவும்:",
  "settings.shop.printedNote":
    "இந்த விவரங்கள் ஒவ்வொரு புதிய இன்வாய்ஸிலும் அச்சிடப்படும்.",
  "settings.shop.englishNote":
    "கடையின் பெயரும் முகவரியும் நீங்கள் தட்டச்சு செய்தபடியே இன்வாய்ஸில் அச்சிடப்படும். முழு இன்வாய்ஸும் ஆங்கிலத்திலேயே இருக்க வேண்டுமெனில், அவற்றை ஆங்கிலத்தில் உள்ளிடவும்.",
  "settings.shop.gstinHint": "GST பில்லிங் இயக்கத்தில் இருக்கும்போது தேவை.",
  "settings.shop.stateCodeHint":
    "GSTIN-இன் முதல் இரண்டு இலக்கங்களுடன் பொருந்த வேண்டும்.",
  "settings.billingRules": "பில்லிங் விதிகள்",
  "settings.gst.enableTitle": "GST பில்லிங்கை இயக்கவும்.",
  "settings.gst.enableText":
    "புதிய பில்களில் வரிக்குட்பட்ட தொகையும் CGST + SGST (அல்லது IGST) தொகையும் காட்டப்படும். இதை நிறுத்தினால், பில்களில் மொத்தத் தொகை மட்டுமே காட்டப்படும்.",
  "settings.gst.inclTitle": "விலைகளில் ஏற்கனவே GST உள்ளடங்கியுள்ளது.",
  "settings.gst.inclText":
    "உங்கள் விலைச்சீட்டுகளில் GST சேர்க்கப்படாமல், வரி கூடுதலாகச் சேர்க்கப்பட வேண்டுமெனில் இந்தத் தேர்வை நீக்கவும். GST பில்லிங் இயக்கத்தில் இருக்கும்போது மட்டுமே இது பொருந்தும்.",
  "settings.gst.needsShopDetails":
    "உங்கள் GSTIN மற்றும் மாநிலக் குறியீட்டை “{tab}” தாவலில் சேர்த்து முதலில் சேமிக்கவும். இவை இல்லாமல் GST பில்களை உருவாக்க முடியாது.",
  "settings.prefix.label": "இன்வாய்ஸ் முன்னொட்டு *",
  "settings.prefix.example": "இன்வாய்ஸ் எண் எடுத்துக்காட்டு:",
  "settings.discount.label": "காசாளர் தள்ளுபடி வரம்பு (%) *",
  "settings.discount.hint":
    "ஒரு பில்லில் காசாளர் வழங்கக்கூடிய அதிகபட்ச தள்ளுபடி. உரிமையாளருக்கு வரம்பு இல்லை.",
  "settings.confirmTitle": "இந்த மாற்றங்களை உறுதிப்படுத்தவும்",
  "settings.staff.intro":
    "புதிய நபரைச் சேர்க்க, Supabase-இல் அவரது உள்நுழைவை உருவாக்கவும் (Authentication, பின்னர் Users, பின்னர் Add user). அவர் இங்கு காசாளராகத் தோன்றுவார்; பிறகு அவரது பெயரையும் பொறுப்பையும் அமைக்கலாம்.",
  "settings.staff.noEmails":
    "இங்கு மின்னஞ்சல்கள் காட்டப்படாது; எனவே ஒவ்வொருவருக்கும் தெளிவான பெயரைக் கொடுக்கவும்.",
  "settings.staff.confirmOwner":
    "{name} அவர்களை உரிமையாளராக்கலாமா?\n\nஉரிமையாளர்கள் விலைகள், இருப்பு, அறிக்கைகள், அமைப்புகள் உட்பட அனைத்தையும் பார்க்கவும் மாற்றவும் முடியும்.",
  "settings.staff.confirmInactive":
    "{name} அவர்களைச் செயலற்றவராக்கலாமா?\n\nஅவர்களால் இனி செயலியைப் பயன்படுத்த முடியாது. அவர்களின் முந்தைய பில்கள் பாதுகாப்பாக இருக்கும்; எப்போது வேண்டுமானாலும் மீண்டும் செயல்படுத்தலாம்.",
  "settings.account.title": "எனது கணக்கு",
  "settings.account.signedIn": "உள்நுழைந்துள்ளவர்:",
  "settings.account.changePassword": "கடவுச்சொல்லை மாற்று",
  "settings.account.newPassword": "புதிய கடவுச்சொல் *",
  "settings.account.confirmPassword": "புதிய கடவுச்சொல்லை உறுதிப்படுத்தவும் *",
  "settings.account.passwordHint": "குறைந்தது 8 எழுத்துகள்.",
  "settings.account.showPasswords": "கடவுச்சொற்களைக் காட்டு",

  // ===== Settings messages =====
  "settings.msg.shopSaved":
    "கடை விவரங்கள் சேமிக்கப்பட்டன. அவை புதிய இன்வாய்ஸ்களில் தோன்றும்.",
  "settings.msg.billingSaved":
    "GST மற்றும் பில்லிங் அமைப்புகள் சேமிக்கப்பட்டன. புதிய பில்கள் இவற்றைப் பயன்படுத்தும்.",
  "settings.msg.passwordChanged": "உங்கள் கடவுச்சொல் மாற்றப்பட்டது.",
  "settings.msg.staffSaved":
    "{name} அவர்களுக்கான மாற்றங்கள் சேமிக்கப்பட்டன. பொறுப்பு அல்லது நிலை மாற்றம், அவர்கள் அடுத்த முறை உள்நுழையும்போது அவர்களின் மெனுவில் தெரியும்.",
  "settings.msg.shopNameRequired": "கடையின் பெயர் தேவை.",
  "settings.msg.shopNameLong":
    "கடையின் பெயர் மிக நீளமாக உள்ளது (அதிகபட்சம் 100 எழுத்துகள்).",
  "settings.msg.addressLong":
    "முகவரி மிக நீளமாக உள்ளது (அதிகபட்சம் 300 எழுத்துகள்).",
  "settings.msg.phoneInvalid":
    "தொலைபேசி எண்ணில் இலக்கங்கள், இடைவெளிகள் மற்றும் + - ( ) மட்டுமே இருக்க வேண்டும் (அதிகபட்சம் 20 எழுத்துகள்).",
  "settings.msg.gstinRequired":
    "GST பில்லிங் இயக்கத்தில் இருக்கும்போது GSTIN தேவை.",
  "settings.msg.gstinInvalid":
    "GSTIN சரியானது அல்ல. இது 15 எழுத்துகளைக் கொண்டது, எடுத்துக்காட்டு: 33AAAAA0000A1Z5.",
  "settings.msg.stateRequired":
    "GST பில்லிங் இயக்கத்தில் இருக்கும்போது மாநிலக் குறியீடு தேவை.",
  "settings.msg.stateFormat":
    "மாநிலக் குறியீடு 2 இலக்கங்களாக இருக்க வேண்டும்; எடுத்துக்காட்டு: தமிழ்நாட்டிற்கு 33.",
  "settings.msg.stateMismatch":
    "மாநிலக் குறியீடு ({code}) GSTIN-இன் முதல் இரண்டு இலக்கங்களுடன் ({gstin}) பொருந்த வேண்டும்.",
  "settings.msg.prefixInvalid":
    "இன்வாய்ஸ் முன்னொட்டு 1 முதல் 10 எழுத்துகள் அல்லது இலக்கங்களாக இருக்க வேண்டும்; எடுத்துக்காட்டு: INV.",
  "settings.msg.discountRequired":
    "காசாளர் தள்ளுபடி வரம்பை (0 முதல் 100 வரை) உள்ளிடவும்.",
  "settings.msg.discountRange":
    "காசாளர் தள்ளுபடி வரம்பு 0 முதல் 100 வரையிலான எண்ணாக இருக்க வேண்டும் (இரண்டு தசம இடங்கள் வரை).",
  "settings.msg.warnGstOn":
    "GST பில்லிங் இயக்கப்படும். ஒவ்வொரு புதிய பில்லும் CGST மற்றும் SGST (அல்லது IGST) தனித்தனியாகக் காட்டும் GST பில்லாக இருக்கும்.",
  "settings.msg.warnGstOff":
    "GST பில்லிங் நிறுத்தப்படும். புதிய பில்களில் GST விவரம் இல்லாமல் மொத்தத் தொகை மட்டுமே காட்டப்படும்.",
  "settings.msg.warnInclusive":
    "புதிய GST பில்களில் விலைகளில் GST உள்ளடங்கியதாகக் கருதப்படும்.",
  "settings.msg.warnExclusive":
    "புதிய GST பில்களில் விலைகளில் GST சேராததாகக் கருதப்படும். GST கூடுதலாகச் சேர்க்கப்படும்; எனவே அதே விலைச்சீட்டுக்கு வாடிக்கையாளர்கள் அதிகம் செலுத்த வேண்டியிருக்கும்.",
  "settings.msg.warnPrefix":
    "புதிய பில்கள் {prefix} முன்னொட்டைப் பயன்படுத்தும்; அவற்றின் எண்ணிக்கை மீண்டும் 000001-இல் தொடங்கும். ஏற்கனவே உள்ள இன்வாய்ஸ்கள் தங்கள் எண்களை வைத்திருக்கும்.",
  "settings.msg.warnSaved": "ஏற்கனவே சேமிக்கப்பட்ட பில்கள் மாறாது.",
  "settings.msg.choosePerson": "ஒரு நபரைத் தேர்ந்தெடுக்கவும்.",
  "settings.msg.nameRequired": "பெயர் தேவை.",
  "settings.msg.nameLong":
    "பெயர் மிக நீளமாக உள்ளது (அதிகபட்சம் 100 எழுத்துகள்).",
  "settings.msg.roleInvalid":
    "பொறுப்பு உரிமையாளர் அல்லது காசாளராக இருக்க வேண்டும்.",
  "settings.msg.selfLockout":
    "உங்கள் சொந்த உரிமையாளர் அணுகலை நீக்கவோ, உங்கள் கணக்கைச் செயலற்றதாக்கவோ முடியாது.",
  "settings.msg.lastOwner":
    "எப்போதும் குறைந்தது ஒரு செயலில் உள்ள உரிமையாளர் இருக்க வேண்டும்.",
  "settings.msg.personNotFound": "இந்த நபரைக் கண்டுபிடிக்க முடியவில்லை.",
  "settings.msg.noPermissionPerson": "இந்த நபரை மாற்ற உங்களுக்கு அனுமதி இல்லை.",
  "settings.msg.pwShort":
    "புதிய கடவுச்சொல் குறைந்தது 8 எழுத்துகளைக் கொண்டிருக்க வேண்டும்.",
  "settings.msg.pwLong":
    "புதிய கடவுச்சொல் மிக நீளமாக உள்ளது (அதிகபட்சம் 72 எழுத்துகள்).",
  "settings.msg.pwMismatch": "இரண்டு கடவுச்சொற்களும் பொருந்தவில்லை.",
  "settings.msg.pwWeak":
    "அந்தக் கடவுச்சொல் மிகவும் பலவீனமாக உள்ளது. எழுத்துகளும் இலக்கங்களும் கலந்த குறைந்தது 8 எழுத்துகளைப் பயன்படுத்தவும்.",
  "settings.msg.pwSame":
    "புதிய கடவுச்சொல் உங்கள் தற்போதைய கடவுச்சொல்லிலிருந்து வேறுபட்டிருக்க வேண்டும்.",
  "settings.msg.pwReauth":
    "பாதுகாப்புக்காக, வெளியேறி மீண்டும் உள்நுழைந்த பிறகு உங்கள் கடவுச்சொல்லை மாற்றவும்.",
  "settings.msg.discountBetween":
    "காசாளர் தள்ளுபடி வரம்பு 0 முதல் 100 வரை இருக்க வேண்டும்.",
  "settings.msg.valueNotAllowed":
    "ஒரு மதிப்பு அனுமதிக்கப்படவில்லை. படிவத்தைச் சரிபார்க்கவும்.",
  "settings.msg.noPermission": "இதை மாற்ற உங்களுக்கு அனுமதி இல்லை.",
  "settings.msg.noPermissionShop":
    "கடை அமைப்புகளை மாற்ற உங்களுக்கு அனுமதி இல்லை.",
  "settings.msg.somethingWrong": "ஏதோ தவறு ஏற்பட்டது. மீண்டும் முயற்சிக்கவும்.",

  // ===== Dashboard =====
  "dashboard.welcome": "வணக்கம், {name}",
  "dashboard.glanceOwner": "உங்கள் கடையின் ஒரு பார்வை.",
  "dashboard.glanceCashier": "உங்கள் பில்களின் ஒரு பார்வை.",
  "dashboard.todaySales": "இன்றைய விற்பனை",
  "dashboard.mySalesToday": "இன்று என் விற்பனை",
  "dashboard.totalSales": "மொத்த விற்பனை",
  "dashboard.myTotalSales": "என் மொத்த விற்பனை",
  "dashboard.totalReturns": "மொத்தத் திரும்பப் பெறுதல்கள்",
  "dashboard.returnsOnMyBills": "என் பில்களின் திரும்பப் பெறுதல்கள்",
  "dashboard.totalProducts": "மொத்தப் பொருட்கள்",
  "dashboard.lowStockAlerts": "குறைந்த இருப்பு எச்சரிக்கைகள்",
  "dashboard.billOne": "{count} பில்",
  "dashboard.billMany": "{count} பில்",
  "dashboard.afterReturns": "திரும்பப் பெறுதலுக்குப் பின்: {amount}",
  "dashboard.withReturns": "திரும்பப் பெறுதலுடன் {bills}",
  "dashboard.productsDetail": "{active} செயலில் · {inactive} செயலற்றவை",
  "dashboard.lowStockDetail": "{outOfStock} இருப்பு இல்லை · {low} குறைவு",
  "dashboard.itemsToRestock": "மீண்டும் இருப்பு சேர்க்க வேண்டியவை",
  "dashboard.noLowItems": "எந்தப் பொருளும் குறைந்த இருப்பில் இல்லை.",
  "dashboard.outOfStock": "இருப்பு இல்லை",
  "dashboard.lowStock": "குறைந்த இருப்பு",
  "dashboard.viewStockOne": "இருப்பைப் பார்க்க ({total} எச்சரிக்கை)",
  "dashboard.viewStockMany": "இருப்பைப் பார்க்க ({total} எச்சரிக்கை)",
  "dashboard.loading": "ஏற்றுகிறது...",
  "dashboard.desc.billing": "பில்களை உருவாக்கி பணம் பெறுங்கள்",
  "dashboard.desc.products": "பொருட்களையும் SKU-களையும் சேர்த்து திருத்துங்கள்",
  "dashboard.desc.stock": "அளவு மற்றும் நிறம் வாரியாக இருப்பு",
  "dashboard.desc.sales":
    "முந்தைய பில்கள், பணம் செலுத்தல்கள் மற்றும் திரும்பப் பெறுதல்கள்",
  "dashboard.desc.returns":
    "பொருட்களைத் திரும்பப் பெற்று வாடிக்கையாளர்களுக்குப் பணம் திருப்பி அளியுங்கள்",
  "dashboard.desc.reports": "தினசரி மற்றும் மாதாந்திர அறிக்கைகள்",
  "dashboard.desc.settings": "கடை விவரங்கள், GST மற்றும் பயனர்கள்",

  // ===== Billing =====
  "billing.subtitle": "பில்களை உருவாக்கி பணம் பெறுங்கள்.",
  "billing.gstNotReadyAlert":
    "GST இயக்கத்தில் உள்ளது, ஆனால் கடையின் GSTIN அல்லது மாநிலக் குறியீடு அமைக்கப்படவில்லை. உரிமையாளர் அவற்றை அமைக்கும் வரை பில்களைச் சேமிக்க முடியாது.",
  "billing.problem.gstNotReady":
    "GST இயக்கத்தில் உள்ளது, ஆனால் கடையின் GSTIN அல்லது மாநிலக் குறியீடு அமைக்கப்படவில்லை.",
  "billing.problem.noItems": "குறைந்தது ஒரு பொருளைச் சேர்க்கவும்.",
  "billing.problem.fixItems":
    "சிவப்பில் குறிக்கப்பட்ட பொருட்களைச் சரிசெய்யவும்.",
  "billing.problem.discountNegative":
    "பில் தள்ளுபடி 0 அல்லது அதற்கு மேல் இருக்க வேண்டும்.",
  "billing.problem.discountTooBig":
    "பில் தள்ளுபடி பில் தொகையை விட அதிகமாக உள்ளது.",
  "billing.problem.discountLimit":
    "{max}%-க்கு மேல் தள்ளுபடிக்கு உரிமையாளர் தேவை. இந்த பில்லில் {percent}% உள்ளது.",
  "billing.problem.paymentAmount":
    "ஒவ்வொரு பணம் செலுத்தலுக்கும் தொகையை உள்ளிடவும், அல்லது அதை நீக்கவும்.",
  "billing.problem.overpaid":
    "செலுத்திய தொகை மொத்தத்தை விட அதிகமாக உள்ளது. இந்த பில்லுக்கான தொகையை மட்டும் உள்ளிடவும்.",
  "billing.problem.customerNeeded":
    "முழுமையாகச் செலுத்தப்படாத பில்லுக்கு வாடிக்கையாளர் பெயர் அல்லது தொலைபேசி எண்ணை உள்ளிடவும்.",
  "billing.line.unavailable":
    "இந்தப் பொருள் இனி கிடைக்காது. தயவுசெய்து நீக்கவும்.",
  "billing.line.quantity":
    "1 அல்லது அதற்கு மேற்பட்ட முழு எண்ணிக்கையை உள்ளிடவும்.",
  "billing.line.stock": "இருப்பில் {stock} மட்டுமே உள்ளது.",
  "billing.line.discountNegative":
    "தள்ளுபடி 0 அல்லது அதற்கு மேல் இருக்க வேண்டும்.",
  "billing.line.discountTooBig": "தள்ளுபடி விலையை விட அதிகமாக உள்ளது.",
  "billing.line.unavailableName": "கிடைக்காத பொருள்",
  "billing.oldBill.title": "இந்த பில் புதிதாகச் சேமிக்கப்படவில்லை.",
  "billing.oldBill.text":
    "முந்தைய முயற்சியிலேயே கீழுள்ள பில் சேமிக்கப்பட்டுவிட்டது. இது அதே விற்பனை என்றால் “பில்லை அழி” அழுத்தவும். வேறு விற்பனை என்றால் மீண்டும் “பில்லைச் சேமி” அழுத்தவும்.",
  "billing.totalLabel": "மொத்தம்",
  "billing.paid": "செலுத்தியது",
  "billing.paidNow": "இப்போது செலுத்தியது",
  "billing.balance": "மீதித் தொகை",
  "billing.loadingInvoice": "இன்வாய்ஸ் ஏற்றுகிறது...",
  "billing.invoiceLoadFailed":
    "பில் சேமிக்கப்பட்டது, ஆனால் இன்வாய்ஸை ஏற்ற முடியவில்லை.",
  "billing.clearConfirm": "இந்த பில்லை அழிக்கலாமா?",
  "billing.clearConfirmRetry":
    "இந்த பில் ஏற்கனவே சேமிக்கப்பட்டிருக்கலாம். இந்தப் பொருட்களுக்கு மீண்டும் பில் போடும் முன் விற்பனைப் பதிவுகளைச் சரிபார்க்கவும். இருந்தாலும் அழிக்கலாமா?",
  "billing.addItems": "பொருட்களைச் சேர்க்கவும்",
  "billing.searchLabel": "பெயர், SKU, அளவு அல்லது நிறம் மூலம் தேடுங்கள்",
  "billing.noMatches": "பொருத்தமான பொருட்கள் இல்லை.",
  "billing.showing":
    "{total}-இல் {shown} காட்டப்படுகின்றன. பட்டியலைச் சுருக்க மேலும் தட்டச்சு செய்யவும்.",
  "billing.billItems": "பில் பொருட்கள்",
  "billing.noItemsYet": "இன்னும் பொருட்கள் இல்லை. மேலே தேடி “சேர்” அழுத்தவும்.",
  "billing.col.product": "பொருள்",
  "billing.col.sizeColour": "அளவு / நிறம்",
  "billing.col.price": "விலை",
  "billing.col.stock": "இருப்பு",
  "billing.col.quantity": "எண்ணிக்கை",
  "billing.col.discountRupees": "தள்ளுபடி (₹)",
  "billing.col.discount": "தள்ளுபடி",
  "billing.col.amount": "தொகை",
  "billing.customer": "வாடிக்கையாளர்",
  "billing.customerNote":
    "பில் முழுமையாகச் செலுத்தப்படவில்லை என்றால் பெயர் அல்லது தொலைபேசி எண் தேவை.",
  "billing.customerEnglishNote":
    "வாடிக்கையாளர் பெயரும் குறிப்புகளும் நீங்கள் தட்டச்சு செய்தபடியே இன்வாய்ஸில் அச்சிடப்படும். இன்வாய்ஸ் ஆங்கிலத்தில் இருக்க வேண்டுமெனில் ஆங்கிலத்தில் உள்ளிடவும்.",
  "billing.name": "பெயர்",
  "billing.phone": "தொலைபேசி",
  "billing.customerGstin": "வாடிக்கையாளர் GSTIN (விருப்பம்)",
  "billing.stateCodeOptional": "மாநிலக் குறியீடு (விருப்பம்)",
  "billing.notesOptional": "குறிப்புகள் (விருப்பம்)",
  "billing.discountPayment": "தள்ளுபடி மற்றும் பணம் செலுத்தல்",
  "billing.billDiscount": "முழு பில்லுக்கான தள்ளுபடி (₹)",
  "billing.discountLimitHint":
    "அனைத்து தள்ளுபடிகளையும் சேர்த்து உங்கள் வரம்பு {max}%.",
  "billing.methodLabel": "முறை",
  "billing.method.cash": "பணம்",
  "billing.method.upi": "UPI",
  "billing.method.card": "கார்டு",
  "billing.amountRupees": "தொகை (₹)",
  "billing.reference": "குறிப்பு எண் (விருப்பம்)",
  "billing.addPaymentHint":
    "பணத்தைப் பெற்ற பிறகு மட்டுமே பணம் செலுத்தலைச் சேர்க்கவும். செலுத்தப்படாத பில்லுக்கு காலியாக விடவும்.",
  "billing.subtotal": "உட்தொகை",
  "billing.discount": "தள்ளுபடி",
  "billing.taxable": "வரிக்குட்பட்ட தொகை",
  "billing.gstIncluded": "(விலைகளில் உள்ளடங்கியது)",
  "billing.btn.add": "சேர்",
  "billing.btn.remove": "நீக்கு",
  "billing.btn.addPayment": "+ பணம் செலுத்தலைச் சேர்",
  "billing.btn.removePayment": "பணம் செலுத்தலை நீக்கு",
  "billing.btn.clearBill": "பில்லை அழி",
  "billing.btn.saveBill": "பில்லைச் சேமி",
  "billing.btn.saving": "சேமிக்கிறது...",
  "billing.btn.retrySave": "மீண்டும் சேமிக்க முயற்சி",
  "billing.btn.printBill": "பில்லை அச்சிடு",
  "billing.btn.outOfStock": "இருப்பு இல்லை",
};

export default ta;
