# مافيا: الإرث القوطي (مشروع الأونلاين الكامل)

يحتوي هذا المشروع على البنية الكاملة للعبة مافيا أونلاين للهاتف بنظام **اللعب دون حكم (Auto-Moderator)** ودعم الدردشة الصوتية المباشرة:

1. **`database/schema.sql`**: قاعدة بيانات PostgreSQL / Supabase (الحسابات، `@username` الفريد، الصورة الشخصية، الأصدقاء، وسجل المباريات).
2. **`server/`**: خادم Node.js + TypeScript + Socket.io + LiveKit Token API مع محرك الحكم الآلي الكامل ومنع كشف الأدوار.
3. **`mobile_flutter/`**: تطبيق الهاتف بـ Flutter (يدعم 120FPS لحركات البطاقات ودائرة المايك، خطوط التصويت، الصوت المباشر عبر LiveKit، والاتصال الفوري عبر Socket.io).

## خطوات التشغيل السريعة
### 1. قاعدة البيانات
نفّذ ملف `database/schema.sql` في PostgreSQL أو Supabase.

### 2. الخادم (Server)
```bash
cd server
npm install
# أضف متغيرات البيئة: LIVEKIT_API_KEY و LIVEKIT_API_SECRET و LIVEKIT_URL
npm run dev
```

### 3. تطبيق الهاتف (Flutter)
```bash
cd mobile_flutter
flutter pub get
flutter run
```
