import type { Language } from "../../server/src/assistant.ts";

/** The same three sentences in every language, so anyone can follow them. */
export const MEANING = [
  "Paid 1,200 for dinner yesterday, half is Rahul's",
  "Should I buy shoes for 3,000?",
  "Who owes me money?",
] as const;

/** What anyone would say next: a correction after the first sentence, "when, then?" after the second, who had what after a bill. */
export const NEXT_MEANING = { fix: "No, it was 800", when: "So when can I buy them?", bill: "The paneer was mine, the biryani Rahul's, and we shared the rest" } as const;

export const SAMPLES: Record<Language, {
  name: string;
  says: readonly [string, string, string];
  next: { fix: string; when: string; bill: string };
}> = {
  "mr-IN": { name: "मराठी", says: ["काल dinner चे 1200 दिले, अर्धे राहुलचे", "3000 चे shoes घेऊ का?", "मला कोणाकडून पैसे यायचे आहेत?"],
    next: { fix: "नाही, 800 होते", when: "मग कधी घेता येतील?",
      bill: "पनीर माझं, बिर्याणी राहुलची, बाकी आम्ही दोघांनी share केलं" } },
  "hi-IN": { name: "हिन्दी", says: ["कल dinner के 1200 दिए, आधे राहुल के", "3000 के shoes ले लूँ क्या?", "मुझे किससे पैसे लेने हैं?"],
    next: { fix: "नहीं, 800 थे", when: "तो फिर कब लूँ?",
      bill: "पनीर मेरा था, बिरयानी राहुल की, बाकी हमने आधा-आधा किया" } },
  "en-IN": { name: "English", says: [...MEANING], next: NEXT_MEANING },
  "bn-IN": { name: "বাংলা", says: ["কাল dinner-এ 1200 টাকা দিয়েছি, অর্ধেক রাহুলের", "3000 টাকার shoes কিনব?", "আমি কার কাছে টাকা পাই?"],
    next: { fix: "না, 800 ছিল", when: "তাহলে কবে কিনতে পারব?",
      bill: "পনির আমার, বিরিয়ানি রাহুলের, বাকিটা আমরা দুজনে share করেছি" } },
  "gu-IN": { name: "ગુજરાતી", says: ["કાલે dinner ના 1200 આપ્યા, અડધા રાહુલના", "3000 ના shoes લઉં?", "મારે કોની પાસેથી પૈસા લેવાના છે?"],
    next: { fix: "ના, 800 હતા", when: "તો પછી ક્યારે લઈ શકું?",
      bill: "પનીર મારું, બિરયાની રાહુલની, બાકી અમે બંનેએ share કર્યું" } },
  "kn-IN": { name: "ಕನ್ನಡ", says: ["ನಿನ್ನೆ dinner ಗೆ 1200 ಕೊಟ್ಟೆ, ಅರ್ಧ ರಾಹುಲ್‌ದು", "3000 ಕ್ಕೆ shoes ತಗೊಳ್ಳಲಾ?", "ನನಗೆ ಯಾರು ದುಡ್ಡು ಕೊಡಬೇಕು?"],
    next: { fix: "ಇಲ್ಲ, 800 ಆಗಿತ್ತು", when: "ಹಾಗಾದ್ರೆ ಯಾವಾಗ ತಗೊಳ್ಳಬಹುದು?",
      bill: "ಪನೀರ್ ನಂದು, ಬಿರಿಯಾನಿ ರಾಹುಲ್‌ದು, ಉಳಿದದ್ದು ನಾವಿಬ್ಬರೂ share ಮಾಡಿದ್ವಿ" } },
  "ml-IN": { name: "മലയാളം", says: ["ഇന്നലെ dinner-ന് 1200 കൊടുത്തു, പകുതി രാഹുലിന്റെ", "3000 രൂപയ്ക്ക് shoes വാങ്ങട്ടെ?", "എനിക്ക് ആരാണ് പൈസ തരാനുള്ളത്?"],
    next: { fix: "അല്ല, 800 ആയിരുന്നു", when: "എങ്കിൽ എപ്പോൾ വാങ്ങാം?",
      bill: "പനീർ എന്റേത്, ബിരിയാണി രാഹുലിന്റേത്, ബാക്കി ഞങ്ങൾ രണ്ടുപേരും share ചെയ്തു" } },
  "od-IN": { name: "ଓଡ଼ିଆ", says: ["କାଲି dinner ପାଇଁ 1200 ଦେଲି, ଅଧା ରାହୁଲର", "3000 ଟଙ୍କାର shoes କିଣିବି କି?", "ମୋତେ କିଏ ଟଙ୍କା ଦେବାର ଅଛି?"],
    next: { fix: "ନା, 800 ଥିଲା", when: "ତାହେଲେ କେବେ କିଣିପାରିବି?",
      bill: "ପନିର ମୋର, ବିରିଆନି ରାହୁଲର, ବାକି ଆମେ ଦୁହେଁ share କଲୁ" } },
  "pa-IN": { name: "ਪੰਜਾਬੀ", says: ["ਕੱਲ੍ਹ dinner ਦੇ 1200 ਦਿੱਤੇ, ਅੱਧੇ ਰਾਹੁਲ ਦੇ", "3000 ਦੇ shoes ਲੈ ਲਵਾਂ?", "ਮੈਂ ਕਿਸ ਤੋਂ ਪੈਸੇ ਲੈਣੇ ਹਨ?"],
    next: { fix: "ਨਹੀਂ, 800 ਸਨ", when: "ਤਾਂ ਫਿਰ ਕਦੋਂ ਲਵਾਂ?",
      bill: "ਪਨੀਰ ਮੇਰਾ, ਬਿਰਿਆਨੀ ਰਾਹੁਲ ਦੀ, ਬਾਕੀ ਅਸੀਂ ਦੋਵਾਂ ਨੇ share ਕੀਤਾ" } },
  "ta-IN": { name: "தமிழ்", says: ["நேத்து dinner-க்கு 1200 கொடுத்தேன், பாதி ராகுலோடது", "3000 ரூபாய்க்கு shoes வாங்கலாமா?", "எனக்கு யார் பணம் தரணும்?"],
    next: { fix: "இல்ல, 800 தான்", when: "அப்போ எப்போ வாங்கலாம்?",
      bill: "பனீர் என்னோடது, பிரியாணி ராகுலோடது, மீதி நாங்க ரெண்டு பேரும் share பண்ணோம்" } },
  "te-IN": { name: "తెలుగు", says: ["నిన్న dinner కి 1200 ఇచ్చాను, సగం రాహుల్‌ది", "3000 పెట్టి shoes కొనొచ్చా?", "నాకు ఎవరు డబ్బులు ఇవ్వాలి?"],
    next: { fix: "కాదు, 800 అయ్యింది", when: "అయితే ఎప్పుడు కొనొచ్చు?",
      bill: "పనీర్ నాది, బిర్యానీ రాహుల్‌ది, మిగతాది మేమిద్దరం share చేసుకున్నాం" } },
};
