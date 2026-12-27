import { normalizeLanguageCode } from '@khaana/shared';

/** Text on the parent's Chai Spark page, in the language saved for that contact. */
export interface SparkText {
  heading: string;
  listen: string;
  record: string;
  recording: string;
  stop: string;
  retake: string;
  send: string;
  sending: string;
  tryAgain: string;
  allowMic: string;
  thanks: string;
  thanksDetail: string;
}

const ENGLISH: SparkText = {
  heading: 'A question for you',
  listen: 'Listen to the question',
  record: 'Tap to speak',
  recording: 'Listening...',
  stop: 'Done speaking',
  retake: 'Record again',
  send: 'Send',
  sending: 'Sending...',
  tryAgain: 'Something went wrong. Please try again.',
  allowMic: 'Please allow the microphone, then try again.',
  thanks: 'Thank you!',
  thanksDetail: 'Your reply has reached your family.',
};

export const SPARK_TEXT: Record<string, SparkText> = {
  'en-IN': ENGLISH,
  'hi-IN': {
    heading: 'आपके लिए एक सवाल',
    listen: 'सवाल सुनिए',
    record: 'बोलने के लिए दबाइए',
    recording: 'सुन रहे हैं...',
    stop: 'बोलना हो गया',
    retake: 'फिर से बोलिए',
    send: 'भेजिए',
    sending: 'भेज रहे हैं...',
    tryAgain: 'कुछ गड़बड़ हो गई। कृपया फिर से कोशिश कीजिए।',
    allowMic: 'कृपया माइक की अनुमति दीजिए, फिर कोशिश कीजिए।',
    thanks: 'धन्यवाद!',
    thanksDetail: 'आपका जवाब परिवार तक पहुँच गया।',
  },
  'mr-IN': {
    heading: 'तुमच्यासाठी एक प्रश्न',
    listen: 'प्रश्न ऐका',
    record: 'बोलण्यासाठी दाबा',
    recording: 'ऐकत आहोत...',
    stop: 'बोलून झालं',
    retake: 'पुन्हा बोला',
    send: 'पाठवा',
    sending: 'पाठवत आहोत...',
    tryAgain: 'काहीतरी चूक झाली. कृपया पुन्हा प्रयत्न करा.',
    allowMic: 'कृपया माइकला परवानगी द्या, मग पुन्हा प्रयत्न करा.',
    thanks: 'धन्यवाद!',
    thanksDetail: 'तुमचं उत्तर कुटुंबापर्यंत पोहोचलं.',
  },
  'ta-IN': {
    heading: 'உங்களுக்கு ஒரு கேள்வி',
    listen: 'கேள்வியைக் கேளுங்கள்',
    record: 'பேச அழுத்தவும்',
    recording: 'கேட்கிறோம்...',
    stop: 'பேசி முடித்தேன்',
    retake: 'மீண்டும் பேசவும்',
    send: 'அனுப்பவும்',
    sending: 'அனுப்புகிறோம்...',
    tryAgain: 'ஏதோ தவறாகிவிட்டது. மீண்டும் முயற்சிக்கவும்.',
    allowMic: 'மைக்கை அனுமதித்து, மீண்டும் முயற்சிக்கவும்.',
    thanks: 'நன்றி!',
    thanksDetail: 'உங்கள் பதில் குடும்பத்தினரை அடைந்தது.',
  },
  'bn-IN': {
    heading: 'আপনার জন্য একটি প্রশ্ন',
    listen: 'প্রশ্নটি শুনুন',
    record: 'কথা বলতে চাপুন',
    recording: 'শুনছি...',
    stop: 'বলা হয়ে গেছে',
    retake: 'আবার বলুন',
    send: 'পাঠান',
    sending: 'পাঠানো হচ্ছে...',
    tryAgain: 'কিছু একটা সমস্যা হয়েছে। আবার চেষ্টা করুন।',
    allowMic: 'মাইকের অনুমতি দিন, তারপর আবার চেষ্টা করুন।',
    thanks: 'ধন্যবাদ!',
    thanksDetail: 'আপনার উত্তর পরিবারের কাছে পৌঁছে গেছে।',
  },
  'gu-IN': {
    heading: 'તમારા માટે એક સવાલ',
    listen: 'સવાલ સાંભળો',
    record: 'બોલવા માટે દબાવો',
    recording: 'સાંભળી રહ્યા છીએ...',
    stop: 'બોલાઈ ગયું',
    retake: 'ફરીથી બોલો',
    send: 'મોકલો',
    sending: 'મોકલી રહ્યા છીએ...',
    tryAgain: 'કંઈક ગડબડ થઈ. કૃપા કરીને ફરી પ્રયત્ન કરો.',
    allowMic: 'કૃપા કરીને માઇકની મંજૂરી આપો, પછી ફરી પ્રયત્ન કરો.',
    thanks: 'આભાર!',
    thanksDetail: 'તમારો જવાબ પરિવાર સુધી પહોંચી ગયો.',
  },
  'kn-IN': {
    heading: 'ನಿಮಗಾಗಿ ಒಂದು ಪ್ರಶ್ನೆ',
    listen: 'ಪ್ರಶ್ನೆ ಕೇಳಿ',
    record: 'ಮಾತನಾಡಲು ಒತ್ತಿ',
    recording: 'ಕೇಳುತ್ತಿದ್ದೇವೆ...',
    stop: 'ಮಾತು ಮುಗಿಯಿತು',
    retake: 'ಮತ್ತೆ ಮಾತನಾಡಿ',
    send: 'ಕಳುಹಿಸಿ',
    sending: 'ಕಳುಹಿಸುತ್ತಿದ್ದೇವೆ...',
    tryAgain: 'ಏನೋ ತಪ್ಪಾಗಿದೆ. ದಯವಿಟ್ಟು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    allowMic: 'ದಯವಿಟ್ಟು ಮೈಕ್‌ಗೆ ಅನುಮತಿ ನೀಡಿ, ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    thanks: 'ಧನ್ಯವಾದಗಳು!',
    thanksDetail: 'ನಿಮ್ಮ ಉತ್ತರ ಕುಟುಂಬಕ್ಕೆ ತಲುಪಿದೆ.',
  },
  'ml-IN': {
    heading: 'നിങ്ങൾക്കായി ഒരു ചോദ്യം',
    listen: 'ചോദ്യം കേൾക്കൂ',
    record: 'സംസാരിക്കാൻ അമർത്തൂ',
    recording: 'കേൾക്കുന്നു...',
    stop: 'സംസാരിച്ചു കഴിഞ്ഞു',
    retake: 'വീണ്ടും സംസാരിക്കൂ',
    send: 'അയയ്ക്കൂ',
    sending: 'അയയ്ക്കുന്നു...',
    tryAgain: 'എന്തോ കുഴപ്പമുണ്ടായി. ദയവായി വീണ്ടും ശ്രമിക്കൂ.',
    allowMic: 'ദയവായി മൈക്ക് അനുവദിച്ച ശേഷം വീണ്ടും ശ്രമിക്കൂ.',
    thanks: 'നന്ദി!',
    thanksDetail: 'നിങ്ങളുടെ മറുപടി കുടുംബത്തിന് കിട്ടി.',
  },
  'od-IN': {
    heading: 'ଆପଣଙ୍କ ପାଇଁ ଗୋଟିଏ ପ୍ରଶ୍ନ',
    listen: 'ପ୍ରଶ୍ନ ଶୁଣନ୍ତୁ',
    record: 'କହିବା ପାଇଁ ଦବାନ୍ତୁ',
    recording: 'ଶୁଣୁଛୁ...',
    stop: 'କହିସାରିଲି',
    retake: 'ପୁଣି କହନ୍ତୁ',
    send: 'ପଠାନ୍ତୁ',
    sending: 'ପଠାଉଛୁ...',
    tryAgain: 'କିଛି ଭୁଲ ହୋଇଗଲା। ଦୟାକରି ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।',
    allowMic: 'ଦୟାକରି ମାଇକ୍‌କୁ ଅନୁମତି ଦିଅନ୍ତୁ, ତାପରେ ପୁଣି ଚେଷ୍ଟା କରନ୍ତୁ।',
    thanks: 'ଧନ୍ୟବାଦ!',
    thanksDetail: 'ଆପଣଙ୍କ ଉତ୍ତର ପରିବାର ପାଖରେ ପହଞ୍ଚିଗଲା।',
  },
  'pa-IN': {
    heading: 'ਤੁਹਾਡੇ ਲਈ ਇੱਕ ਸਵਾਲ',
    listen: 'ਸਵਾਲ ਸੁਣੋ',
    record: 'ਬੋਲਣ ਲਈ ਦਬਾਓ',
    recording: 'ਸੁਣ ਰਹੇ ਹਾਂ...',
    stop: 'ਬੋਲ ਲਿਆ',
    retake: 'ਦੁਬਾਰਾ ਬੋਲੋ',
    send: 'ਭੇਜੋ',
    sending: 'ਭੇਜ ਰਹੇ ਹਾਂ...',
    tryAgain: 'ਕੁਝ ਗੜਬੜ ਹੋ ਗਈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
    allowMic: 'ਕਿਰਪਾ ਕਰਕੇ ਮਾਈਕ ਦੀ ਇਜਾਜ਼ਤ ਦਿਓ, ਫਿਰ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
    thanks: 'ਧੰਨਵਾਦ!',
    thanksDetail: 'ਤੁਹਾਡਾ ਜਵਾਬ ਪਰਿਵਾਰ ਤੱਕ ਪਹੁੰਚ ਗਿਆ।',
  },
  'te-IN': {
    heading: 'మీ కోసం ఒక ప్రశ్న',
    listen: 'ప్రశ్న వినండి',
    record: 'మాట్లాడటానికి నొక్కండి',
    recording: 'వింటున్నాము...',
    stop: 'మాట్లాడటం అయింది',
    retake: 'మళ్ళీ మాట్లాడండి',
    send: 'పంపండి',
    sending: 'పంపుతున్నాము...',
    tryAgain: 'ఏదో తప్పు జరిగింది. దయచేసి మళ్ళీ ప్రయత్నించండి.',
    allowMic: 'దయచేసి మైక్‌కు అనుమతి ఇచ్చి, మళ్ళీ ప్రయత్నించండి.',
    thanks: 'ధన్యవాదాలు!',
    thanksDetail: 'మీ సమాధానం కుటుంబానికి చేరింది.',
  },
};

export function sparkTextFor(language: string | undefined): SparkText {
  return SPARK_TEXT[normalizeLanguageCode(language ?? 'en-IN')] ?? ENGLISH;
}
