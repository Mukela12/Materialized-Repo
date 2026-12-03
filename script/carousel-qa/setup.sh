#!/usr/bin/env bash
# Carousel card QA, local only. Renders every embed card across 8 screen sizes,
# 5 video shapes and 6 carousel settings (240 renders) and fails on anything
# clipped, overlapping, misaligned, unreadably small, split mid-word, or a hotel
# card without its paid-link label.
#
#   1. bash script/carousel-qa/setup.sh            (once: test videos + QA rows)
#   2. start the local server (port 5111) and keep `python3 -m http.server 5199`
#      running in $OUT/media
#   3. PW=<path to playwright> OUT=$OUT node script/carousel-qa/harness.cjs
#
# It only ever touches the local database (mtrlzd_local) and rows titled
# "QA carousel ...". Screenshots land in $OUT/shots/<variant>/.
set -euo pipefail
OUT="${OUT:?set OUT to a scratch folder}"
DB=postgresql://localhost:5432/mtrlzd_local
mkdir -p "$OUT/media"
for spec in "169=1280x720" "916=720x1280" "11=720x720" "45=720x900"; do
  n=${spec%%=*}; s=${spec#*=}
  ffmpeg -loglevel error -y -f lavfi -i "testsrc2=size=${s}:rate=24" -t 4 -pix_fmt yuv420p -movflags +faststart "$OUT/media/v${n}.mp4"
done
ffmpeg -loglevel error -y -f lavfi -i "color=c=0xF4F1EA:size=720x1280:rate=24" -t 4 -pix_fmt yuv420p -movflags +faststart "$OUT/media/vbright916.mp4"

SRC=$(psql $DB -tAc "select v.id from videos v join users u on u.id=v.creator_id where u.email='creator@mtrlzd.test' limit 1")
COLS=$(psql $DB -tAc "select string_agg(quote_ident(column_name), ',' order by ordinal_position) from information_schema.columns where table_name='videos' and column_name not in ('id','title','video_url','embed_code','utm_code')")
IMG_P='https://images.unsplash.com/photo-1594938298603-c8148c4dae35?w=300&h=300&fit=crop'
IMG_H='https://staging-cdn.wink.travel/img/staging/account/686b0ee5-2090-11ee-8262-4200a9fe0102/ugpqxo0rmv1rtigosjes-1?w=640'
: > "$OUT/videos.txt"
for n in 169 916 11 45 bright916; do
  id=$(psql $DB -tAc "insert into videos (id,title,video_url,$COLS) select gen_random_uuid(), 'QA carousel $n', 'http://127.0.0.1:5199/v$n.mp4', $COLS from videos where id='$SRC' returning id" | head -1)
  echo "$n $id" >> "$OUT/videos.txt"
  # A priced product, a short and a very long hotel name, and a product with
  # no photo and its own button text: the cases that broke layouts before.
  # Then two cards that are only a link (no price, no button), with and
  # without a photo: those carry the arrow chip.
  psql $DB -q -c "insert into video_product_overlays (video_id,name,product_url,image_url,price,price_cents,currency,brand_name,button_label,position,start_time,source) values
    ('$id','Sage Linen Blazer','https://example.com/p','$IMG_P','189.00',18900,'USD','Maison Demo',null,'bottom','0','manual'),
    ('$id','TraveliGo Hotel','https://example.com/h1','$IMG_H','from \$59',null,'USD','Bangkok','BOOK NOW','bottom','0','wink'),
    ('$id','The Peninsula Bangkok Riverside Suites','https://example.com/h2','$IMG_H','from \$1,240',null,'USD','Bangkok','BOOK NOW','bottom','0','wink'),
    ('$id','Hand-rolled Silk Scarf','https://example.com/s',null,'45.00',null,'USD','Atelier Nord','SHOP LOOK','bottom','0','manual'),
    ('$id','Silver Pumps','https://example.com/l1','$IMG_P',null,null,null,'Yuul Yie',null,'bottom','0','manual'),
    ('$id','Membership','https://example.com/l2',null,null,null,null,'Openhouse',null,'bottom','0','manual')"
done
echo "QA videos: $OUT/videos.txt"
