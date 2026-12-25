import type { Language } from "../../server/src/assistant.ts";

/** The same three sentences in every language, so anyone can follow them. */
export const MEANING = [
  "Paid 1,200 for dinner yesterday, half is Rahul's",
  "Should I buy shoes for 3,000?",
  "Who owes me money?",
] as const;

export const SAMPLES: Record<Language, { name: string; says: readonly [string, string, string] }> = {
  "mr-IN": { name: "मराठी", says: ["काल dinner चे 1200 दिले, अर्धे राहुलचे", "3000 चे shoes घेऊ का?", "मला कोणाकडून पैसे यायचे आहेत?"] },
  "hi-IN": { name: "हिन्दी", says: ["कल dinner के 1200 दिए, आधे राहुल के", "3000 के shoes ले लूँ क्या?", "मुझे किससे पैसे लेने हैं?"] },
  "en-IN": { name: "English", says: [...MEANING] },
  "bn-IN": { name: "বাংলা", says: ["কাল dinner-এ 1200 টাকা দিয়েছি, অর্ধেক রাহুলের", "3000 টাকার shoes কিনব?", "আমি কার কাছে টাকা পাই?"] },
  "gu-IN": { name: "ગુજરાતી", says: ["કાલે dinner ના 1200 આપ્યા, અડધા રાહુલના", "3000 ના shoes લઉં?", "મારે કોની પાસેથી પૈસા લેવાના છે?"] },
  "kn-IN": { name: "ಕನ್ನಡ", says: ["ನಿನ್ನೆ dinner ಗೆ 1200 ಕೊಟ್ಟೆ, ಅರ್ಧ ರಾಹುಲ್‌ದು", "3000 ಕ್ಕೆ shoes ತಗೊಳ್ಳಲಾ?", "ನನಗೆ ಯಾರು ದುಡ್ಡು ಕೊಡಬೇಕು?"] },
  "ml-IN": { name: "മലയാളം", says: ["ഇന്നലെ dinner-ന് 1200 കൊടുത്തു, പകുതി രാഹുലിന്റെ", "3000 രൂപയ്ക്ക് shoes വാങ്ങട്ടെ?", "എനിക്ക് ആരാണ് പൈസ തരാനുള്ളത്?"] },
  "od-IN": { name: "ଓଡ଼ିଆ", says: ["କାଲି dinner ପାଇଁ 1200 ଦେଲି, ଅଧା ରାହୁଲର", "3000 ଟଙ୍କାର shoes କିଣିବି କି?", "ମୋତେ କିଏ ଟଙ୍କା ଦେବାର ଅଛି?"] },
  "pa-IN": { name: "ਪੰਜਾਬੀ", says: ["ਕੱਲ੍ਹ dinner ਦੇ 1200 ਦਿੱਤੇ, ਅੱਧੇ ਰਾਹੁਲ ਦੇ", "3000 ਦੇ shoes ਲੈ ਲਵਾਂ?", "ਮੈਂ ਕਿਸ ਤੋਂ ਪੈਸੇ ਲੈਣੇ ਹਨ?"] },
  "ta-IN": { name: "தமிழ்", says: ["நேத்து dinner-க்கு 1200 கொடுத்தேன், பாதி ராகுலோடது", "3000 ரூபாய்க்கு shoes வாங்கலாமா?", "எனக்கு யார் பணம் தரணும்?"] },
  "te-IN": { name: "తెలుగు", says: ["నిన్న dinner కి 1200 ఇచ్చాను, సగం రాహుల్‌ది", "3000 పెట్టి shoes కొనొచ్చా?", "నాకు ఎవరు డబ్బులు ఇవ్వాలి?"] },
};
