import { normalizeLanguageCode } from '@khaana/shared';

/** Text on the group invite page, in the language the guest picks. */
export interface JoinText {
  title: string;
  detail: string;
  name: string;
  join: string;
  full: string;
  members: string;
  share: string;
  saved: string;
  changeName: string;
  noEpisode: string;
  playAll: string;
  play: string;
  preparing: string;
}

const ENGLISH: JoinText = {
  title: 'Join without an account',
  detail: 'Share short voice stories and listen to the family’s Sunday Adda.',
  name: 'Your name',
  join: 'Join',
  full: 'This group is full, but you can still listen below.',
  members: 'In this group',
  share: 'Share a voice story',
  saved: 'Saved! It can feature in the next Sunday Adda.',
  changeName: 'Change name',
  noEpisode: 'No episode yet.',
  playAll: 'Play all',
  play: 'Play',
  preparing: 'Getting ready...',
};

export const JOIN_TEXT: Record<string, JoinText> = {
  'en-IN': ENGLISH,
  'hi-IN': {
    title: 'बिना अकाउंट के जुड़िए',
    detail: 'छोटे-छोटे किस्से बोलकर भेजिए और परिवार का संडे अड्डा सुनिए।',
    name: 'आपका नाम',
    join: 'जुड़िए',
    full: 'यह ग्रुप भर गया है, लेकिन आप नीचे सुन सकते हैं।',
    members: 'इस ग्रुप में',
    share: 'अपना किस्सा सुनाइए',
    saved: 'सेव हो गया! यह अगले संडे अड्डा में आ सकता है।',
    changeName: 'नाम बदलिए',
    noEpisode: 'अभी कोई एपिसोड नहीं है।',
    playAll: 'पूरा सुनिए',
    play: 'सुनिए',
    preparing: 'तैयार हो रहा है...',
  },
  'mr-IN': {
    title: 'अकाउंटशिवाय सामील व्हा',
    detail: 'छोटे किस्से बोलून पाठवा आणि कुटुंबाचा संडे अड्डा ऐका.',
    name: 'तुमचं नाव',
    join: 'सामील व्हा',
    full: 'हा ग्रुप भरला आहे, पण तुम्ही खाली ऐकू शकता.',
    members: 'या ग्रुपमध्ये',
    share: 'तुमचा किस्सा सांगा',
    saved: 'सेव्ह झालं! हे पुढच्या संडे अड्ड्यात येऊ शकतं.',
    changeName: 'नाव बदला',
    noEpisode: 'अजून एकही एपिसोड नाही.',
    playAll: 'पूर्ण ऐका',
    play: 'ऐका',
    preparing: 'तयार होत आहे...',
  },
  'ta-IN': {
    title: 'கணக்கு இல்லாமல் சேருங்கள்',
    detail: 'சிறு கதைகளைப் பேசி அனுப்புங்கள், குடும்பத்தின் சண்டே அட்டாவைக் கேளுங்கள்.',
    name: 'உங்கள் பெயர்',
    join: 'சேருங்கள்',
    full: 'இந்தக் குழு நிரம்பிவிட்டது, ஆனால் கீழே கேட்கலாம்.',
    members: 'இந்தக் குழுவில்',
    share: 'உங்கள் கதையைச் சொல்லுங்கள்',
    saved: 'சேமிக்கப்பட்டது! அடுத்த சண்டே அட்டாவில் வரலாம்.',
    changeName: 'பெயரை மாற்றவும்',
    noEpisode: 'இன்னும் எபிசோட் இல்லை.',
    playAll: 'முழுவதும் கேளுங்கள்',
    play: 'கேளுங்கள்',
    preparing: 'தயாராகிறது...',
  },
  'bn-IN': {
    title: 'অ্যাকাউন্ট ছাড়াই যোগ দিন',
    detail: 'ছোট ছোট গল্প বলে পাঠান আর পরিবারের সানডে আড্ডা শুনুন।',
    name: 'আপনার নাম',
    join: 'যোগ দিন',
    full: 'এই গ্রুপ ভরে গেছে, তবে নিচে শুনতে পারেন।',
    members: 'এই গ্রুপে',
    share: 'আপনার গল্প বলুন',
    saved: 'সেভ হয়েছে! এটি পরের সানডে আড্ডায় আসতে পারে।',
    changeName: 'নাম বদলান',
    noEpisode: 'এখনও কোনো পর্ব নেই।',
    playAll: 'পুরোটা শুনুন',
    play: 'শুনুন',
    preparing: 'তৈরি হচ্ছে...',
  },
  'gu-IN': {
    title: 'એકાઉન્ટ વગર જોડાઓ',
    detail: 'નાની નાની વાતો બોલીને મોકલો અને પરિવારનો સન્ડે અડ્ડા સાંભળો.',
    name: 'તમારું નામ',
    join: 'જોડાઓ',
    full: 'આ ગ્રુપ ભરાઈ ગયું છે, પણ તમે નીચે સાંભળી શકો છો.',
    members: 'આ ગ્રુપમાં',
    share: 'તમારી વાત કહો',
    saved: 'સેવ થઈ ગયું! આ આગલા સન્ડે અડ્ડામાં આવી શકે છે.',
    changeName: 'નામ બદલો',
    noEpisode: 'હજી કોઈ એપિસોડ નથી.',
    playAll: 'આખું સાંભળો',
    play: 'સાંભળો',
    preparing: 'તૈયાર થઈ રહ્યું છે...',
  },
  'kn-IN': {
    title: 'ಖಾತೆ ಇಲ್ಲದೆ ಸೇರಿ',
    detail: 'ಚಿಕ್ಕ ಕಥೆಗಳನ್ನು ಹೇಳಿ ಕಳುಹಿಸಿ, ಕುಟುಂಬದ ಸಂಡೇ ಅಡ್ಡಾ ಕೇಳಿ.',
    name: 'ನಿಮ್ಮ ಹೆಸರು',
    join: 'ಸೇರಿ',
    full: 'ಈ ಗುಂಪು ತುಂಬಿದೆ, ಆದರೆ ಕೆಳಗೆ ಕೇಳಬಹುದು.',
    members: 'ಈ ಗುಂಪಿನಲ್ಲಿ',
    share: 'ನಿಮ್ಮ ಕಥೆ ಹೇಳಿ',
    saved: 'ಉಳಿಸಲಾಗಿದೆ! ಇದು ಮುಂದಿನ ಸಂಡೇ ಅಡ್ಡಾದಲ್ಲಿ ಬರಬಹುದು.',
    changeName: 'ಹೆಸರು ಬದಲಿಸಿ',
    noEpisode: 'ಇನ್ನೂ ಯಾವುದೇ ಸಂಚಿಕೆ ಇಲ್ಲ.',
    playAll: 'ಪೂರ್ತಿ ಕೇಳಿ',
    play: 'ಕೇಳಿ',
    preparing: 'ಸಿದ್ಧವಾಗುತ್ತಿದೆ...',
  },
  'ml-IN': {
    title: 'അക്കൗണ്ട് ഇല്ലാതെ ചേരൂ',
    detail: 'ചെറിയ കഥകൾ പറഞ്ഞ് അയയ്ക്കൂ, കുടുംബത്തിന്റെ സൺഡേ അഡ്ഡ കേൾക്കൂ.',
    name: 'നിങ്ങളുടെ പേര്',
    join: 'ചേരൂ',
    full: 'ഈ ഗ്രൂപ്പ് നിറഞ്ഞു, പക്ഷേ താഴെ കേൾക്കാം.',
    members: 'ഈ ഗ്രൂപ്പിൽ',
    share: 'നിങ്ങളുടെ കഥ പറയൂ',
    saved: 'സേവ് ചെയ്തു! അടുത്ത സൺഡേ അഡ്ഡയിൽ വന്നേക്കാം.',
    changeName: 'പേര് മാറ്റൂ',
    noEpisode: 'ഇതുവരെ എപ്പിസോഡ് ഇല്ല.',
    playAll: 'മുഴുവൻ കേൾക്കൂ',
    play: 'കേൾക്കൂ',
    preparing: 'തയ്യാറാകുന്നു...',
  },
  'od-IN': {
    title: 'ଆକାଉଣ୍ଟ ବିନା ଯୋଗ ଦିଅନ୍ତୁ',
    detail: 'ଛୋଟ ଛୋଟ କଥା କହି ପଠାନ୍ତୁ ଏବଂ ପରିବାରର ସଣ୍ଡେ ଆଡ୍ଡା ଶୁଣନ୍ତୁ।',
    name: 'ଆପଣଙ୍କ ନାମ',
    join: 'ଯୋଗ ଦିଅନ୍ତୁ',
    full: 'ଏହି ଗ୍ରୁପ୍ ପୂର୍ଣ୍ଣ ହୋଇଛି, କିନ୍ତୁ ତଳେ ଶୁଣିପାରିବେ।',
    members: 'ଏହି ଗ୍ରୁପ୍‌ରେ',
    share: 'ଆପଣଙ୍କ କଥା କହନ୍ତୁ',
    saved: 'ସେଭ୍ ହୋଇଗଲା! ଏହା ଆଗାମୀ ସଣ୍ଡେ ଆଡ୍ଡାରେ ଆସିପାରେ।',
    changeName: 'ନାମ ବଦଳାନ୍ତୁ',
    noEpisode: 'ଏପର୍ଯ୍ୟନ୍ତ କୌଣସି ଏପିସୋଡ୍ ନାହିଁ।',
    playAll: 'ସବୁ ଶୁଣନ୍ତୁ',
    play: 'ଶୁଣନ୍ତୁ',
    preparing: 'ପ୍ରସ୍ତୁତ ହେଉଛି...',
  },
  'pa-IN': {
    title: 'ਬਿਨਾਂ ਅਕਾਊਂਟ ਦੇ ਜੁੜੋ',
    detail: 'ਛੋਟੇ-ਛੋਟੇ ਕਿੱਸੇ ਬੋਲ ਕੇ ਭੇਜੋ ਅਤੇ ਪਰਿਵਾਰ ਦਾ ਸੰਡੇ ਅੱਡਾ ਸੁਣੋ।',
    name: 'ਤੁਹਾਡਾ ਨਾਮ',
    join: 'ਜੁੜੋ',
    full: 'ਇਹ ਗਰੁੱਪ ਭਰ ਗਿਆ ਹੈ, ਪਰ ਤੁਸੀਂ ਹੇਠਾਂ ਸੁਣ ਸਕਦੇ ਹੋ।',
    members: 'ਇਸ ਗਰੁੱਪ ਵਿੱਚ',
    share: 'ਆਪਣਾ ਕਿੱਸਾ ਸੁਣਾਓ',
    saved: 'ਸੇਵ ਹੋ ਗਿਆ! ਇਹ ਅਗਲੇ ਸੰਡੇ ਅੱਡਾ ਵਿੱਚ ਆ ਸਕਦਾ ਹੈ।',
    changeName: 'ਨਾਮ ਬਦਲੋ',
    noEpisode: 'ਅਜੇ ਕੋਈ ਐਪੀਸੋਡ ਨਹੀਂ ਹੈ।',
    playAll: 'ਪੂਰਾ ਸੁਣੋ',
    play: 'ਸੁਣੋ',
    preparing: 'ਤਿਆਰ ਹੋ ਰਿਹਾ ਹੈ...',
  },
  'te-IN': {
    title: 'ఖాతా లేకుండానే చేరండి',
    detail: 'చిన్న కథలు చెప్పి పంపండి, కుటుంబ సండే అడ్డా వినండి.',
    name: 'మీ పేరు',
    join: 'చేరండి',
    full: 'ఈ గ్రూప్ నిండిపోయింది, కానీ మీరు కింద వినవచ్చు.',
    members: 'ఈ గ్రూప్‌లో',
    share: 'మీ కథ చెప్పండి',
    saved: 'సేవ్ అయింది! ఇది తర్వాతి సండే అడ్డాలో రావచ్చు.',
    changeName: 'పేరు మార్చండి',
    noEpisode: 'ఇంకా ఎపిసోడ్ లేదు.',
    playAll: 'మొత్తం వినండి',
    play: 'వినండి',
    preparing: 'సిద్ధమవుతోంది...',
  },
};

export function joinTextFor(language: string): JoinText {
  return JOIN_TEXT[normalizeLanguageCode(language)] ?? ENGLISH;
}
