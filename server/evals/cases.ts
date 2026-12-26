import type { Kind } from "../src/money.ts";

/** Expected: [kind, amount, my spend in rupees, debts in rupees by name]. */
export type Want = [Kind, number, number, Record<string, number>?, number?];
export interface Case { say: string; want: Want[] | "ask" | "talk" }

// Said on a Tuesday. The last number in a Want is days ago.
export const CASES: Case[] = [
  // Marathi
  { say: "ऑटोला ऐंशी रुपये दिले", want: [["spent", 80, 80]] },
  { say: "आज भाजीला ₹120 गेले आणि रिक्षाला ₹80.", want: [["spent", 120, 120], ["spent", 80, 80]] },
  { say: "मी Amit-ला 2500 उसने दिले.", want: [["lent", 2500, 0, { Amit: 2500 }]] },
  { say: "अमितने अडीच हजार परत दिले", want: [["got_back", 2500, 0, { Amit: -2500 }]] },
  { say: "काल जेवणाचे दीड हजार झाले, मी दिले, रोहन आणि सागर मध्ये समान वाटायचे", want: [["split", 1500, 500, { Rohan: 500, Sagar: 500 }, 1]] },
  { say: "पगार आला 85000", want: [["received", 85000, 0]] },
  { say: "आईला औषधांसाठी साडेतीनशे खर्च केले", want: [["spent", 350, 350]] },
  { say: "प्रियाने सिनेमाची तिकिटं काढली, सहाशेची, अर्धे माझे", want: [["they_paid", 600, 300, { Priya: -300 }]] },
  { say: "परवा पेट्रोल टाकलं 500 चं", want: [["spent", 500, 500, {}, 2]] },
  { say: "मी सागरकडून एक हजार उसने घेतले", want: [["borrowed", 1000, 0, { Sagar: -1000 }]] },
  { say: "सागरचे हजार रुपये मी परत केले", want: [["paid_back", 1000, 0, { Sagar: 1000 }]] },
  // Hindi
  { say: "कल रात dinner के 1250 दिए, आधे Rahul देगा।", want: [["split", 1250, 625, { Rahul: 625 }, 1]] },
  { say: "Petrol में 500 और चाय में 40 रुपये खर्च हुए।", want: [["spent", 500, 500], ["spent", 40, 40]] },
  { say: "राहुल ने खाने का बिल भरा, नौ सौ रुपये, हम तीन लोग थे", want: [["they_paid", 900, 300, { Rahul: -300 }]] },
  { say: "नेहा को पाँच हजार उधार दिए", want: [["lent", 5000, 0, { Neha: 5000 }]] },
  { say: "नेहा ने दो हजार लौटा दिए", want: [["got_back", 2000, 0, { Neha: -2000 }]] },
  { say: "बिजली का बिल ढाई सौ कम आया, बारह सौ पचास भरा", want: [["spent", 1250, 1250]] },
  { say: "मम्मी ने पाँच सौ रुपये दिए दिवाली के", want: [["received", 500, 0]] },
  { say: "जूते लिए अट्ठाईस सौ के credit card से", want: [["spent", 2800, 2800]] },
  { say: "डेढ़ लाख का advance मिला client से", want: [["received", 150000, 0]] },
  // English and Hinglish
  { say: "Paid 1800 for groceries on my credit card.", want: [["spent", 1800, 1800]] },
  { say: "Swiggy 340", want: [["spent", 340, 340]] },
  { say: "Netflix 649 and gym 1500 yaar", want: [["spent", 649, 649], ["spent", 1500, 1500]] },
  { say: "Paid 2400 for turf, we were six people", want: [["split", 2400, 400, { Friends: 2000 }]] },
  { say: "Cab was 900, Riya's part is 200", want: [["split", 900, 700, { Riya: 200 }]] },
  { say: "I paid Karan's phone bill, 799, he will give it back", want: [["split", 799, 0, { Karan: 799 }]] },
  { say: "Amazon refund aaya 1299 ka", want: [["received", 1299, 0]] },
  { say: "Rent 14000 and maid 2500 paid yesterday", want: [["spent", 14000, 14000, {}, 1], ["spent", 2500, 2500, {}, 1]] },
  { say: "Sunday ko movie dekhi 450", want: [["spent", 450, 450, {}, 2]] },
  { say: "Vikram covered my lunch, 180 rupees", want: [["they_paid", 180, 180, { Vikram: -180 }]] },
  { say: "Settled up with Vikram, gave him the 180 I owed", want: [["paid_back", 180, 0, { Vikram: 180 }]] },
  { say: "Zepto se 235 ka saman and auto 60, phir chai 20", want: [["spent", 235, 235], ["spent", 60, 60], ["spent", 20, 20]] },
  // Telugu, Tamil
  { say: "ఆటోకి 150 రూపాయలు ఇచ్చాను", want: [["spent", 150, 150]] },
  { say: "காய்கறிக்கு 200 ரூபாய் செலவு", want: [["spent", 200, 200]] },
  // Questions
  { say: "या महिन्यात मी सगळ्यात जास्त कुठे खर्च केला?", want: "ask" },
  { say: "3000 चे shoes घेऊ का?", want: "ask" },
  { say: "मेरे ऊपर किसका कितना उधार है?", want: "ask" },
  { say: "How much did I spend on food last week", want: "ask" },
  { say: "Can I afford a 20000 phone this month", want: "ask" },
  // Nothing to log
  { say: "हॅलो, ऐकू येतंय का", want: "talk" },
];

/** Never used to tune the instructions, so this score shows how it does on new sentences. */
export const FRESH: Case[] = [
  { say: "दुधाचे बासष्ट रुपये दिले", want: [["spent", 62, 62]] },
  { say: "Snehal-ने मला बाराशे परत केले", want: [["got_back", 1200, 0, { Snehal: -1200 }]] },
  { say: "हॉटेलचं बिल 2000 झालं, मी भरलं, आम्ही चौघं होतो", want: [["split", 2000, 500, { Friends: 1500 }]] },
  { say: "घरभाडं 12000 आणि वीज बिल 940 भरलं", want: [["spent", 12000, 12000], ["spent", 940, 940]] },
  { say: "बाबांनी 3000 पाठवले", want: [["received", 3000, 0]] },
  { say: "ओंकारकडून पाचशे घेतले उधार, उद्या देईन", want: [["borrowed", 500, 0, { Omkar: -500 }]] },
  { say: "दीदी को सात सौ लौटाए", want: [["paid_back", 700, 0, { Didi: 700 }]] },
  { say: "Metro card recharge 200 और lunch 130", want: [["spent", 200, 200], ["spent", 130, 130]] },
  { say: "अर्जुन और मैंने pizza मंगाया 640 का, पैसे मैंने दिए, आधा आधा", want: [["split", 640, 320, { Arjun: 320 }]] },
  { say: "परसों doctor की fees आठ सौ", want: [["spent", 800, 800, {}, 2]] },
  { say: "Freelance ka payment aa gaya 22000", want: [["received", 22000, 0]] },
  { say: "Lent Farhan 1500 bucks", want: [["lent", 1500, 0, { Farhan: 1500 }]] },
  { say: "Farhan ne bola 1500 mein se 500 wapas kar diye", want: [["got_back", 500, 0, { Farhan: -500 }]] },
  { say: "Birthday cake 750, I paid, split with Meera and Dev", want: [["split", 750, 250, { Meera: 250, Dev: 250 }]] },
  { say: "Ishaan paid for the cab, 480, we split it", want: [["they_paid", 480, 240, { Ishaan: -240 }]] },
  { say: "Blinkit 412, medicines 88 yesterday", want: [["spent", 412, 412, {}, 1], ["spent", 88, 88, {}, 1]] },
  { say: "పెట్రోల్ కి 300 పెట్టాను", want: [["spent", 300, 300]] },
  { say: "माझ्याकडे किती पैसे उरलेत?", want: "ask" },
  { say: "Should I buy the 1200 headphones or wait", want: "ask" },
  { say: "आज मौसम अच्छा है", want: "talk" },
  // Days, looked up from Tuesday 22 December
  { say: "Paid 300 for lunch last Friday", want: [["spent", 300, 300, {}, 4]] },
  { say: "सोमवारी भाजीला 40 दिले", want: [["spent", 40, 40, {}, 1]] },
  { say: "गुरुवार को petrol 500 का डलवाया", want: [["spent", 500, 500, {}, 5]] },
  { say: "Wednesday ला haircut 250", want: [["spent", 250, 250, {}, 6]] },
  { say: "12 तारखेला light bill 900 भरलं", want: [["spent", 900, 900, {}, 10]] },
  { say: "I paid 650 for a cab on 28 November", want: [["spent", 650, 650, {}, 24]] },
  // Debts from before
  { say: "Amit owes me 700", want: [["owes_me", 700, 0, { Amit: 700 }]] },
  { say: "मला सागरचे 300 द्यायचे आहेत", want: [["i_owe", 300, 0, { Sagar: -300 }]] },
  { say: "राहुल से 1500 लेने हैं", want: [["owes_me", 1500, 0, { Rahul: 1500 }]] },
  { say: "मुझे अमित को कल 500 देने हैं", want: [["i_owe", 500, 0, { Amit: -500 }]] },
  // Not a payment in rupees that happened
  { say: "Will pay 500 to the maid tomorrow", want: "talk" },
  { say: "Paid 20 dollars for the domain", want: "talk" },
];
