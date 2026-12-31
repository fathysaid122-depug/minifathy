# ٠٣ — خلي الـ Figma Agent يطلّع تصميم أحسن من أول مرة

## الملخص
٣ نصايح عملية للتعامل مع Figma Agent، ومعاها البرومبت اللي بيتكلم عنه الفيديو:
1. **اربطه بالـ Design System بتاعك** واكتب `@` عشان تختار الـ Components بالاسم.
2. **اطلب ٣ Variations من الأول** (safe / bold / minimal) بدل ما تعدّل نسخة واحدة ١٠ مرات.
3. **ابعتله Screenshot** لتصميم عاجبك وقوله: «خد منه الإحساس، مش الشكل». ولو النتيجة قربت، كمّل التعديل بنفسك بدل ما تفضل تكتب برومبت.

## المصدر
- اللينك الأصلي: https://vt.tiktok.com/YSJPj3rr7h/
- اللينك الكامل: https://www.tiktok.com/@uiux.elsaey/video/7718605739039673620
- الحساب: `@uiux.elsaey`
- المدة: ٠:٤١

## البرومبت الأصلي (من كابشن الفيديو)
```
Design a [screen] for [product] using only components from my design system.
Give me 3 variations: 1) safe 2) bold 3) minimal.
Use this screenshot for mood only (spacing, contrast, feel), not layout.
Keep text in Arabic, RTL, and real content (no lorem ipsum).
```

## اللي اتنفذ في الديمو
`index.html` فيه حاجتين شغالين:
1. **باني برومبت:** حقول (المنتج، الشاشة، الـ Design System، الإحساس) + اختيار الـ Components بالاسم، وبيولّد نفس قالب البرومبت أعلاه جاهز للنسخ.
2. **٣ Variations حقيقية لنفس الشاشة** (رئيسية محفظة رقمية، عربي RTL، محتوى حقيقي — رصيد ٢٣٬٤٠٠٫٠٠ ج.م، أهداف، إحصائيات) في تلات شخصيات مختلفة:
   - **Safe:** كارت رصيد غامق + قائمة أهداف بسيطة.
   - **Bold:** خلفية داكنة وتباين عالي وتدرّج بنفسجي/ليموني.
   - **Minimal:** أبيض، دونات تشارت، sparkline، مسافات واسعة.

## اللي لسه
- الديمو بيعرض الـ ٣ Variations كمحاكاة HTML/CSS، مش ملف Figma حقيقي. الخطوة الجاية لو عايز: تبعت الـ Design System link للـ Figma Agent مع نفس البرومبت، وتاخد الـ ٣ Variations جوه Figma وتعدّل عليهم.
- مفيش أي حساب Figma اتفتح أو اتعدّل.
