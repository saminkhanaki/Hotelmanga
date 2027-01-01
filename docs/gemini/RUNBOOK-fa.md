# راهنمای مرحله‌به‌مرحلهٔ Gemini برای m21 (جدول‌های داده)

هدف: پر کردن رستوران/کافه/بار (`venue`)، بلیط (`ticket_link`)، مسیر فرودگاه (`transport_route`) و رویدادها (`event`). هتل‌ها در این زنجیره نیستند (بانک هتل تأیید شده است). `price_band` برای ونیوها می‌ماند و فقط برای هتل‌ها حذف شده است.

## آماده‌سازی (یک بار)
1. در پوشهٔ سایت (`hotelmanga-site`): `git pull` و بعد `node scripts/gemini-inputs.mjs` (ضمیمه‌ها را از دادهٔ فعلی می‌سازد).
2. Python 3 نصب باشد. چیز دیگری لازم نیست (نه pip، نه Excel).
3. همهٔ فایل‌هایی که از Gemini می‌گیرید را در `docs\gemini\work\` ذخیره کنید (UTF-8، پسوند `.csv`). همهٔ دستورها از ریشهٔ `hotelmanga-site` اجرا می‌شوند.
4. **ونیوها:** Gemini مختصات و لینک نقشه نمی‌دهد و فقط Place ID (`ChIJ...`) می‌دهد (ذخیرهٔ Place ID مجاز است، ذخیرهٔ مختصات Google نه). بعد از ذخیرهٔ فایل، `node scripts\venue-osm.mjs docs\gemini\work\venue-c005.csv` را بزنید؛ مختصات را از OpenStreetMap می‌گیرد (بدون کلید، حدود یک ثانیه برای هر مکان) و `venue-c005.osm.csv` می‌سازد. مکان‌هایی که در OSM پیدا نشوند بدون مختصات می‌مانند و فهرست می‌شوند. بررسی‌کننده و import روی فایل `.osm.csv` اجرا می‌شوند (خروجی تمیز: `venue-c005.osm.clean.csv`).
5. برای هر دسته یک گفتگوی تازه، قوی‌ترین مدل، جستجوی وب روشن. متن بین «COPY FROM HERE» و «END» را کپی کنید، جای `<PASTE ...>` (از جمله تاریخ امروز) را پر کنید و ضمیمه را بدهید. فقط بلوک کد (CSV) را ذخیره کنید.

## ترتیب دقیق
| # | کار | پرامپت و ضمیمه | بررسی | به Claude بدهید | ورود به بانک |
| --- | --- | --- | --- | --- | --- |
| 1 | **Pilot: فقط c005** (آکیهابارا) | `prompts/job-2-venues.md` + `inputs/venue/c005.csv` + `inputs/anime-ids.csv` | `python docs\gemini\tools\check_gemini_output.py venue docs\gemini\work\venue-c005.osm.csv` | سه فایل `venue-c005.csv`، `.clean.csv`، `.problems.csv` + ۳ تا ۵ لینک نقشه که خودتان باز کردید | `node scripts\import-bank.mjs venue docs\gemini\work\venue-c005.osm.clean.csv` |
| | **صبر کنید تا Claude تأیید کند.** بعد از تأیید بروید مرحلهٔ ۲. | | | | |
| 2 | بلیط دسته‌های A تا D (هر دسته یک گفتگو) | `job-3-tickets.md` + `inputs/ticket/known-ids.csv` | `... check_gemini_output.py ticket docs\gemini\work\tickets-A.csv` | سه فایل هر دسته | `node scripts\import-bank.mjs ticket ...tickets-A.clean.csv` |
| 3 | فرودگاه‌ها، یکی‌یکی: NRT، HND، KIX، ITM، NGO، FUK، CTS (اول NRT و HND برای سفر نومازو) | `job-4-airport-transport.md` + `inputs/clusters.csv` | `... check_gemini_output.py transport docs\gemini\work\transport-NRT.csv` | سه فایل هر فرودگاه | `node scripts\import-bank.mjs transport ...transport-NRT.clean.csv` |
| 4 | رویداد 6A: نمایشگاه FR@GMENTS نومازو (از ۱۹ فوریه ۲۰۲۷) | `job-6-events.md` بخش 6A + `inputs/anime-ids.csv` + `inputs/ticket/known-ids.csv` | `... check_gemini_output.py event docs\gemini\work\events-6A.csv` | سه فایل | `node scripts\import-bank.mjs event ...events-6A.clean.csv` |
| 5 | رویداد 6B: ۱۶ مکان استمپ‌ری شیزوئوکا (ساعت، روزهای تعطیل، قیمت) | همان فایل، بخش 6B | همان با `events-6B.csv` | سه فایل + نام مکان‌هایی که Gemini در ۵ خط آخر «نامطمئن» گفت | همان با `events-6B.clean.csv` |
| 6 | بلیط دستهٔ E (نمایشگاه نومازو، Chibi Maruko-chan Land، Kakegawa Bird Garden) | `job-3-tickets.md` دستهٔ E (بعد از مرحلهٔ ۴ و ۵) | مثل مرحلهٔ ۲ با `tickets-E.csv` | سه فایل | مثل مرحلهٔ ۲ |
| 7 | ونیو، موج ۱: c001 تا c008 (بدون c005 که pilot بود): هر خوشه یک گفتگو | `job-2-venues.md` + `inputs/venue/cNNN.csv` | مثل مرحلهٔ ۱ (اول `venue-osm.mjs`) با `venue-cNNN.csv` | سه فایل هر خوشه (می‌توانید چند خوشه را با هم بیاورید) | مثل مرحلهٔ ۱ |
| 8 | ونیو، موج ۲ (c009 تا c038، ۳۰ خوشه) و بعد موج ۳ (c039 تا c075، ۳۷ خوشه) | همان | همان | همان | همان |

نکته‌ها:
- اگر چند خوشه دارید، همه را اول چک کنید و بعد با هم وارد کنید. خطای ERROR را (از `.problems.csv`) به همان گفتگوی Gemini بدهید: «فقط این ردیف‌ها را اصلاح کن و جدول کامل را دوباره بده». WARN را نگه دارید و به Claude بدهید.
- بلیط و رویدادِ بدون هیچ منبع باز شده، رد می‌شود («no source, no row»). `target_id` در بلیط فقط از `known-ids.csv` است، وگرنه خالی بماند و `target_name` پر شود.
- هر پوشه‌ای که وارد می‌کنید خروجی پیش‌نویس (`draft`) است و به `..\HotelManga\03-Phase2-Build\drafts` می‌رود (بیرون از مخزن عمومی). چیزی تا تأیید شما وارد `data/` نمی‌شود.
- موج ۲ و ۳ زیاد است (۶۷ گفتگو). پیشنهاد: اول خوشه‌های سفر مرجع (c003، c032، c004، c005، c006) و بعد بقیه؛ Claude بعد از pilot می‌گوید کدام‌ها ارزش دارند.

## بعد از تأیید: ورود به مخزن
1. Claude ردیف‌های بررسی‌شده را `checked` می‌کند؛ شما چند لینک نقشه و لینک بلیط را باز می‌کنید و برای ردیف‌های مورد تأییدتان `status` را در فایل `.clean.csv` به `verified` تغییر می‌دهید.
2. از ریشهٔ مخزن، برای هر فایل (با نوع مناسب `venue`، `ticket`، `transport`، `event`):
   `node scripts\import-bank.mjs venue docs\gemini\work\venue-c005.clean.csv --into-repo --verified-by Samin --verified-on 2026-12-18`
3. بعد از همهٔ فایل‌ها: `node scripts\build-index.mjs --write` و `node scripts\validate-data.mjs` (باید Validation passed بدهد). سپس commit و PR.

## تازه‌سازی رویدادها (پیشنهاد، منتظر تأیید شما)
رویدادها تاریخ انقضا دارند. پیشنهاد: هر ماه یک بار پرامپت 6A را برای رویدادهایی که در ۶۰ روز آینده شروع یا تمام می‌شوند تکرار کنید، و شش هفته پیش از هر سفر مرجع یک بار همهٔ رویدادهای آن منطقه را دوباره بررسی کنید. نمایشگاه نومازو تا ۲۳ مارس ۲۰۲۷ و رالی تا ۲۸ فوریه ۲۰۲۷ است.

## فایل‌ها
`prompts/` پرامپت‌ها (job-2, 3, 4, 6) · `tools/check_gemini_output.py` بررسی‌کننده · `inputs/` ضمیمه‌ها (با `scripts/gemini-inputs.mjs` ساخته می‌شوند؛ `reference.json` را بررسی‌کننده می‌خواند) · `work/` فایل‌های شما (commit نمی‌شود).
