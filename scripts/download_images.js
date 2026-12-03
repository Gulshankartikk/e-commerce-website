import fs from 'fs';
import path from 'path';

const IMAGES = [
  {
    url: 'https://images.unsplash.com/photo-1590658268037-6bf12165a8df?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-airbeat-pro.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1572536147248-ac59a8abfa4b?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-airbeat-pro-2.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-vitals-x2.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1508685096489-7aacd43bd3b1?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-vitals-x2-2.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-velocity.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1608231387042-66d1773070a5?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-velocity-2.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1584100936595-c0654b55a2e2?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-pillow.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1545454675-3531b543be5d?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-soundbar.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1556905055-8f358a7a47b2?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-hoodie.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1583454110551-21f2fa2afe61?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-dumbbells.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-lamp.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-cloudwalk.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1551107696-a4b0c5a0d9a2?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-trailblaze.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1606220588913-b3aacb4d2f46?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-airbeat-lite.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-studiomax.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-fitband-s3.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-yogamat.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1552902865-b72c031ac5ea?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-joggers.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1585771724684-38269d6639fd?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-purifier.jpg',
  },
  // Electronics (+4)
  {
    url: 'https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-boombox-portable-speaker.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1599669454699-248893623440?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-gaming-headset-pro.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1609091839311-d5365f9ff1c5?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-powerbank-20k.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1587826080692-f439cd0b70da?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/nova-webcam-4k.jpg',
  },
  // Fashion (+6)
  {
    url: 'https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-urban-sneakers.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1560769629-975ec94e6a86?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-slipon-loafers.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-bomber-jacket.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-polo-tee.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1542272604-787c3835535d?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-denim-jeans.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-daypack-backpack.jpg',
  },
  // Home & Living (+7)
  {
    url: 'https://images.unsplash.com/photo-1517668808822-9ebb02f2a0e6?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-kettle-electric.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1518455027359-f3f8164ba6bd?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-desk-organizer.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-linen-bedsheet.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1602928321679-560bb453f190?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-aroma-diffuser.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-ceramic-mugs.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1563861826100-9cb868fdbe1c?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-wall-clock.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1580301762395-21ce84d00bc6?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/haven-throw-blanket.jpg',
  },
  // Sports (+7)
  {
    url: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-kettlebell-12kg.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1598289431512-b97b0917affc?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-resistance-bands.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1518611012118-696072aa579a?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-jump-rope.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-foam-roller.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1602143407151-7111542de6e8?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/pulse-bottle-insulated.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1541625602330-2277a4c46182?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-cycling-gloves.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/products/stride-gym-duffel.jpg',
  },
  // Categories
  {
    url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/categories/cat-electronics.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1489987707025-afc232f7ea0f?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/categories/cat-fashion.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/categories/cat-home.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1517838277536-f5f99be501cd?w=800&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/categories/cat-sports.jpg',
  },
  // Hero Banners
  {
    url: 'https://images.unsplash.com/photo-1508700115892-45ecd05ae2ad?w=1600&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/banners/banner-audio.jpg',
  },
  {
    url: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=1600&auto=format&fit=crop&q=80',
    dest: 'frontend/public/images/banners/banner-fashion.jpg',
  },
];

async function downloadAll() {
  console.log('🚀 Downloading product & category images to local storage...');
  for (const item of IMAGES) {
    try {
      const dir = path.dirname(item.dest);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const res = await fetch(item.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(item.dest, buffer);

      // Also copy to backend/uploads
      const filename = path.basename(item.dest);
      const backendCopy = path.join('backend/uploads', filename);
      fs.writeFileSync(backendCopy, buffer);

      console.log(`  ✅ Saved: ${filename} (${Math.round(buffer.length / 1024)} KB)`);
    } catch (err) {
      console.error(`  ❌ Failed: ${item.dest} - ${err.message}`);
    }
  }
  console.log('🎉 All images downloaded successfully and stored locally!');
}

downloadAll();
