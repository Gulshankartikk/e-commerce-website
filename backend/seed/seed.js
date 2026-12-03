/**
 * Minimal seed: demo admin + user, 4 categories, 4 brands, 8 products,
 * 1 hero banner, 1 welcome coupon.
 * Run: npm run seed
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import User from '../src/models/User.js';
import Category from '../src/models/Category.js';
import Brand from '../src/models/Brand.js';
import Product from '../src/models/Product.js';
import Banner from '../src/models/Banner.js';
import Coupon from '../src/models/Coupon.js';
import Review from '../src/models/Review.js';
import AIChatSession from '../src/models/AIChat.js';
import DeliveryAgent from '../src/models/DeliveryAgent.js';

const localImg = (relPath) => ({ url: relPath, publicId: '' });

export const seedData = async () => {
  console.log('Seeding FlashShop demo catalog & images…');

  await Promise.all([
    User.deleteMany({ email: { $in: ['admin@flashshop.com', 'demo@flashshop.com', 'seller@flashshop.com', 'manager@flashshop.com', 'agent@flashshop.com', 'admin@luxora.shop', 'demo@luxora.shop', 'seller@luxora.shop', 'manager@luxora.shop'] } }),
    Category.deleteMany({}), Brand.deleteMany({}), Product.deleteMany({}), Banner.deleteMany({}), Coupon.deleteMany({}),
    Review.deleteMany({}), AIChatSession.deleteMany({}), DeliveryAgent.deleteMany({}),
  ]);

  // Users (password hashing happens in the pre-save hook)
  const [admin, demo, seller, manager, agent] = await User.create([
    { name: 'FlashShop Admin', email: 'admin@flashshop.com', password: 'Admin@12345', role: 'admin', isVerified: true },
    { name: 'FlashShop Customer', email: 'demo@flashshop.com', password: 'Demo@12345', role: 'user', isVerified: true },
    { name: 'Official Seller', email: 'seller@flashshop.com', password: 'Seller@12345', role: 'seller', isVerified: true },
    { name: 'Store Manager', email: 'manager@flashshop.com', password: 'Manager@12345', role: 'manager', isVerified: true },
    { name: 'Rohan Courier', email: 'agent@flashshop.com', password: 'Agent@12345', phone: '9820112233', role: 'delivery_agent', isVerified: true },
    // Aliases for backward compatibility with existing tests
    { name: 'Admin User', email: 'admin@luxora.shop', password: 'Admin@12345', role: 'admin', isVerified: true },
    { name: 'Demo Customer', email: 'demo@luxora.shop', password: 'Demo@12345', role: 'user', isVerified: true },
    { name: 'Seller User', email: 'seller@luxora.shop', password: 'Seller@12345', role: 'seller', isVerified: true },
    { name: 'Manager User', email: 'manager@luxora.shop', password: 'Manager@12345', role: 'manager', isVerified: true },
  ]);

  await DeliveryAgent.create({
    user: agent._id,
    phone: '9820112233',
    vehicleType: 'bike',
    vehicleNumber: 'MH01FS2026',
    hubCity: 'Mumbai',
    servicePincodes: ['400001', '400002', '400050', '560102'],
    isAvailable: true,
  });

  const cats = await Category.create([
    { name: 'Electronics', slug: 'electronics', description: 'Audio, wearables and smart devices', image: localImg('/images/categories/cat-electronics.jpg') },
    { name: 'Fashion', slug: 'fashion', description: 'Apparel and footwear', image: localImg('/images/categories/cat-fashion.jpg') },
    { name: 'Home & Living', slug: 'home-living', description: 'Furniture and decor', image: localImg('/images/categories/cat-home.jpg') },
    { name: 'Sports', slug: 'sports', description: 'Fitness and outdoor gear', image: localImg('/images/categories/cat-sports.jpg') },
  ]);
  const brands = await Brand.create([
    { name: 'Nova', slug: 'nova', logo: localImg('/images/products/nova-airbeat-pro.jpg') },
    { name: 'Stride', slug: 'stride', logo: localImg('/images/products/stride-velocity.jpg') },
    { name: 'Haven', slug: 'haven', logo: localImg('/images/products/haven-pillow.jpg') },
    { name: 'Pulse', slug: 'pulse', logo: localImg('/images/products/pulse-vitals-x2.jpg') },
  ]);
  const cat = Object.fromEntries(cats.map((c) => [c.slug, c._id]));
  const brand = Object.fromEntries(brands.map((b) => [b.slug, b._id]));

  const flashEnd = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
  const products = await Product.create([
    {
      name: 'Nova AirBeat Pro Wireless Earbuds', slug: 'nova-airbeat-pro-wireless-earbuds',
      description: 'Flagship true-wireless earbuds with 42dB hybrid active noise cancellation, spatial audio, and a 36-hour total battery life. IPX5 rated with wireless charging case.',
      highlights: ['42dB Hybrid ANC', '36h battery with case', 'Bluetooth 5.4', 'IPX5 water resistance'],
      price: 4999, mrp: 7999,
      images: [localImg('/images/products/nova-airbeat-pro.jpg'), localImg('/images/products/nova-airbeat-pro-2.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      colors: ['Black', 'White'], variants: [{ color: 'Black', stock: 25 }, { color: 'White', stock: 15 }],
      stock: 40, sold: 320, isFeatured: true, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['earbuds', 'audio', 'anc'],
    },
    {
      name: 'Pulse Vitals X2 Smartwatch', slug: 'pulse-vitals-x2-smartwatch',
      description: 'AMOLED always-on display, dual-band GPS, SpO2 and heart-rate tracking with 14-day battery life. Works with Android and iOS.',
      highlights: ['1.43" AMOLED', '14-day battery', 'Dual-band GPS', '120+ sport modes'],
      price: 6499, mrp: 8999,
      images: [localImg('/images/products/pulse-vitals-x2.jpg'), localImg('/images/products/pulse-vitals-x2-2.jpg')],
      category: cat['electronics'], brand: brand['pulse'],
      colors: ['Midnight', 'Silver'], variants: [{ color: 'Midnight', stock: 18 }, { color: 'Silver', stock: 12 }],
      stock: 30, sold: 210, isFeatured: true, tags: ['smartwatch', 'fitness'],
    },
    {
      name: 'Stride Velocity Running Shoes', slug: 'stride-velocity-running-shoes',
      description: 'Lightweight racer with responsive nitrogen-infused foam, breathable engineered mesh, and a carbon-composite plate for daily speed work.',
      highlights: ['Nitro foam midsole', '218g (UK 9)', 'Carbon plate', 'Reflective details'],
      price: 3999, mrp: 5499,
      images: [localImg('/images/products/stride-velocity.jpg'), localImg('/images/products/stride-velocity-2.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Volt', 'Black'], sizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10'],
      variants: [
        { color: 'Volt', size: 'UK 8', stock: 10 }, { color: 'Volt', size: 'UK 9', stock: 8 },
        { color: 'Black', size: 'UK 9', stock: 12 }, { color: 'Black', size: 'UK 10', stock: 6 },
      ],
      stock: 36, sold: 415, isFeatured: true, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['shoes', 'running'],
    },
    {
      name: 'Haven CloudRest Memory Foam Pillow', slug: 'haven-cloudrest-memory-foam-pillow',
      description: 'Gel-infused memory foam pillow with an ergonomic contour that keeps your neck aligned. Breathable bamboo-fiber cover, machine washable.',
      highlights: ['Gel-infused foam', 'Ergonomic contour', 'Bamboo cover', '5-year warranty'],
      price: 1499, mrp: 2299,
      images: [localImg('/images/products/haven-pillow.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 60, sold: 150, tags: ['pillow', 'sleep', 'home'],
    },
    {
      name: 'Nova SoundBar S400 Dolby Atmos', slug: 'nova-soundbar-s400-dolby-atmos',
      description: '2.1.2-channel soundbar with wireless subwoofer, up-firing Atmos drivers and HDMI eARC. Cinema-grade sound in a slim profile.',
      highlights: ['Dolby Atmos 2.1.2', 'Wireless subwoofer', 'HDMI eARC', '400W peak output'],
      price: 18999, mrp: 24999,
      images: [localImg('/images/products/nova-soundbar.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      stock: 14, sold: 85, isFeatured: true, tags: ['soundbar', 'audio', 'home theater'],
    },
    {
      name: 'Stride Everyday Cotton Hoodie', slug: 'stride-everyday-cotton-hoodie',
      description: 'Heavyweight 400 GSM brushed cotton hoodie with a relaxed fit, ribbed cuffs and a double-lined hood. Pre-shrunk and fade-resistant.',
      highlights: ['400 GSM cotton', 'Relaxed fit', 'Double-lined hood', 'Pre-shrunk'],
      price: 1999, mrp: 2999,
      images: [localImg('/images/products/stride-hoodie.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Charcoal', 'Navy'], sizes: ['S', 'M', 'L', 'XL'],
      variants: [
        { color: 'Charcoal', size: 'M', stock: 15 }, { color: 'Charcoal', size: 'L', stock: 15 },
        { color: 'Navy', size: 'M', stock: 10 }, { color: 'Navy', size: 'L', stock: 10 },
      ],
      stock: 50, sold: 260, tags: ['hoodie', 'winter'],
    },
    {
      name: 'Pulse PowerFlex Adjustable Dumbbells (2–24kg)', slug: 'pulse-powerflex-adjustable-dumbbells',
      description: 'Space-saving adjustable dumbbell pair replacing 15 sets. Quick-dial weight selection from 2kg to 24kg per hand with a secure locking cradle.',
      highlights: ['2–24kg per hand', 'Quick-dial select', 'Replaces 15 sets', 'Anti-slip grip'],
      price: 24999, mrp: 32999,
      images: [localImg('/images/products/pulse-dumbbells.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      stock: 8, sold: 45, tags: ['gym', 'weights', 'fitness'],
    },
    {
      name: 'Haven Lumen Smart LED Floor Lamp', slug: 'haven-lumen-smart-led-floor-lamp',
      description: 'App-controlled floor lamp with 16M colors, music sync and scene presets. Works with Alexa and Google Home over Wi-Fi.',
      highlights: ['16M colors', 'Alexa & Google Home', 'Music sync', 'Memory function'],
      price: 5499, mrp: 6999,
      images: [localImg('/images/products/haven-lamp.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 22, sold: 95, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['lamp', 'smart home', 'decor'],
    },
    {
      name: 'Stride CloudWalk Everyday Sneakers', slug: 'stride-cloudwalk-everyday-sneakers',
      description: 'Ultra-soft dual-density EVA cushioning with breathable knit upper and anti-skid rubber outsole for all-day city walking.',
      highlights: ['Dual-density EVA', 'Breathable knit upper', 'Anti-skid outsole', 'Machine washable insole'],
      price: 2799, mrp: 3999,
      images: [localImg('/images/products/stride-cloudwalk.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['White', 'Sage'], sizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10'],
      variants: [
        { color: 'White', size: 'UK 8', stock: 12 }, { color: 'White', size: 'UK 9', stock: 14 },
        { color: 'Sage', size: 'UK 8', stock: 10 }, { color: 'Sage', size: 'UK 10', stock: 8 },
      ],
      stock: 44, sold: 290, isFeatured: true, tags: ['shoes', 'sneakers', 'casual'],
    },
    {
      name: 'Stride TrailBlaze Trekking Shoes', slug: 'stride-trailblaze-trekking-shoes',
      description: 'Water-repellent trail & trekking shoes with high-traction Vibram-style lugs, reinforced toe cap, and ankle support collar.',
      highlights: ['Water-repellent upper', 'High-traction lugs', 'Reinforced toe guard', 'Ankle support'],
      price: 4499, mrp: 5999,
      images: [localImg('/images/products/stride-trailblaze.jpg')],
      category: cat['sports'], brand: brand['stride'],
      colors: ['Olive', 'Charcoal'], sizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10'],
      variants: [
        { color: 'Olive', size: 'UK 8', stock: 8 }, { color: 'Olive', size: 'UK 9', stock: 10 },
        { color: 'Charcoal', size: 'UK 9', stock: 9 }, { color: 'Charcoal', size: 'UK 10', stock: 7 },
      ],
      stock: 34, sold: 140, tags: ['shoes', 'trekking', 'outdoor'],
    },
    {
      name: 'Nova AirBeat Lite TWS Earbuds', slug: 'nova-airbeat-lite-tws-earbuds',
      description: 'Compact everyday wireless earbuds with 13mm dynamic drivers, ENC call clarity, 28-hour total playback, and fast USB-C charging.',
      highlights: ['13mm dynamic drivers', '28h total playback', 'Quad-mic ENC calls', 'IPX4 splash proof'],
      price: 1999, mrp: 2999,
      images: [localImg('/images/products/nova-airbeat-lite.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      colors: ['Mint', 'Black'], variants: [{ color: 'Mint', stock: 30 }, { color: 'Black', stock: 25 }],
      stock: 55, sold: 480, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['earbuds', 'audio', 'budget'],
    },
    {
      name: 'Nova StudioMax ANC Headphones', slug: 'nova-studiomax-anc-headphones',
      description: 'Over-ear wireless headphones with 45dB adaptive ANC, LDAC hi-res audio, memory-foam earcups, and 60-hour battery life.',
      highlights: ['45dB Adaptive ANC', '60h battery life', 'Multipoint Bluetooth', 'Hi-Res LDAC'],
      price: 8999, mrp: 12999,
      images: [localImg('/images/products/nova-studiomax.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      colors: ['Matte Black', 'Silver'], variants: [{ color: 'Matte Black', stock: 14 }, { color: 'Silver', stock: 10 }],
      stock: 24, sold: 175, isFeatured: true, tags: ['headphones', 'audio', 'anc'],
    },
    {
      name: 'Pulse FitBand S3 Fitness Tracker', slug: 'pulse-fitband-s3-fitness-tracker',
      description: 'Slim 1.47" AMOLED fitness band with continuous heart-rate, SpO2, sleep stages, 5ATM swim waterproofing, and 14-day battery.',
      highlights: ['1.47" AMOLED display', '5ATM waterproof', '24/7 SpO2 & HR', '14-day battery'],
      price: 2499, mrp: 3499,
      images: [localImg('/images/products/pulse-fitband-s3.jpg')],
      category: cat['electronics'], brand: brand['pulse'],
      colors: ['Black', 'Teal'], variants: [{ color: 'Black', stock: 25 }, { color: 'Teal', stock: 20 }],
      stock: 45, sold: 310, tags: ['fitness', 'tracker', 'wearable'],
    },
    {
      name: 'Pulse GripPro Yoga & Workout Mat (6mm)', slug: 'pulse-grippro-yoga-workout-mat',
      description: 'Eco-friendly dual-layer TPE mat with non-slip wave texture, alignment lines, and carry strap for yoga, pilates, and HIIT.',
      highlights: ['6mm high-density TPE', 'Non-slip dual texture', 'Alignment markers', 'Includes carry strap'],
      price: 1299, mrp: 1999,
      images: [localImg('/images/products/pulse-yogamat.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      colors: ['Sage', 'Slate'], variants: [{ color: 'Sage', stock: 25 }, { color: 'Slate', stock: 20 }],
      stock: 45, sold: 220, tags: ['yoga', 'fitness', 'mat'],
    },
    {
      name: 'Stride AeroFit Training Joggers', slug: 'stride-aerofit-training-joggers',
      description: '4-way stretch moisture-wicking joggers with zippered phone pocket, tapered ankle cuffs, and breathable laser-cut vents.',
      highlights: ['4-way stretch fabric', 'Zippered pockets', 'Moisture-wicking', 'Tapered athletic fit'],
      price: 1699, mrp: 2499,
      images: [localImg('/images/products/stride-joggers.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Charcoal', 'Olive'], sizes: ['S', 'M', 'L', 'XL'],
      variants: [
        { color: 'Charcoal', size: 'M', stock: 12 }, { color: 'Charcoal', size: 'L', stock: 14 },
        { color: 'Olive', size: 'M', stock: 10 }, { color: 'Olive', size: 'L', stock: 10 },
      ],
      stock: 46, sold: 195, tags: ['joggers', 'apparel', 'gym'],
    },
    {
      name: 'Haven PureBreeze Smart Air Purifier', slug: 'haven-purebreeze-smart-air-purifier',
      description: 'True HEPA H13 air purifier covering up to 450 sq ft with real-time PM2.5 sensor, whisper-quiet 22dB sleep mode, and Wi-Fi app control.',
      highlights: ['True HEPA H13 filter', '450 sq ft coverage', 'Live PM2.5 display', '22dB sleep mode'],
      price: 7499, mrp: 9999,
      images: [localImg('/images/products/haven-purifier.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 18, sold: 110, isFeatured: true, tags: ['air purifier', 'smart home', 'home'],
    },
    // Electronics (+4 -> 10 total)
    {
      name: 'Nova BoomBox Portable Bluetooth Speaker', slug: 'nova-boombox-portable-bluetooth-speaker',
      description: 'Rugged IP67 waterproof 30W stereo speaker with deep passive bass radiators, TWS pairing, and 24-hour battery life.',
      highlights: ['30W stereo output', 'IP67 waterproof', '24h playtime', 'USB-C fast charge'],
      price: 3499, mrp: 4999,
      images: [localImg('/images/products/nova-boombox-portable-speaker.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      colors: ['Black', 'Teal'], variants: [{ color: 'Black', stock: 22 }, { color: 'Teal', stock: 16 }],
      stock: 38, sold: 245, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['speaker', 'bluetooth', 'audio'],
    },
    {
      name: 'Nova Pulse 7.1 Surround Gaming Headset', slug: 'nova-pulse-71-surround-gaming-headset',
      description: 'Virtual 7.1 surround sound gaming headset with 50mm neodymium drivers, detachable boom mic, and cooling memory-foam cushions.',
      highlights: ['7.1 Surround Sound', '50mm drivers', 'Detachable ENC mic', 'PC/PS5/Mobile ready'],
      price: 4299, mrp: 5999,
      images: [localImg('/images/products/nova-gaming-headset-pro.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      colors: ['Stealth Black'], variants: [{ color: 'Stealth Black', stock: 28 }],
      stock: 28, sold: 190, tags: ['headset', 'gaming', 'audio'],
    },
    {
      name: 'Pulse VoltMax 20,000mAh 65W Power Bank', slug: 'pulse-voltmax-20000mah-65w-power-bank',
      description: 'High-capacity 20,000mAh aluminum power bank with dual 65W USB-C PD ports capable of fast-charging laptops, tablets, and phones.',
      highlights: ['65W USB-C PD', '20,000mAh capacity', 'Digital LED readout', 'Airline safe'],
      price: 2999, mrp: 4499,
      images: [localImg('/images/products/pulse-powerbank-20k.jpg')],
      category: cat['electronics'], brand: brand['pulse'],
      colors: ['Space Grey'], variants: [{ color: 'Space Grey', stock: 35 }],
      stock: 35, sold: 330, isFeatured: true, tags: ['powerbank', 'charger', 'usb-c'],
    },
    {
      name: 'Nova CrystalCam 4K Streaming Webcam', slug: 'nova-crystalcam-4k-streaming-webcam',
      description: '4K UHD Sony sensor webcam with autofocus, low-light HDR correction, dual noise-canceling microphones, and built-in privacy cover.',
      highlights: ['4K UHD 30fps', 'Auto light correction', 'Dual stereo mics', 'Privacy shutter'],
      price: 5499, mrp: 7499,
      images: [localImg('/images/products/nova-webcam-4k.jpg')],
      category: cat['electronics'], brand: brand['nova'],
      stock: 20, sold: 115, tags: ['webcam', '4k', 'streaming'],
    },
    // Fashion (+6 -> 10 total)
    {
      name: 'Stride UrbanCourt Low-Top Sneakers', slug: 'stride-urbancourt-low-top-sneakers',
      description: 'Classic court-inspired vegan leather sneakers with cushioned Ortholite footbed and stitched rubber cupsole.',
      highlights: ['Vegan leather upper', 'Ortholite insole', 'Stitched cupsole', 'Everyday street style'],
      price: 3299, mrp: 4499,
      images: [localImg('/images/products/stride-urban-sneakers.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['White/Green', 'Black'], sizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10'],
      variants: [
        { color: 'White/Green', size: 'UK 8', stock: 10 }, { color: 'White/Green', size: 'UK 9', stock: 12 },
        { color: 'Black', size: 'UK 9', stock: 10 }, { color: 'Black', size: 'UK 10', stock: 8 },
      ],
      stock: 40, sold: 230, tags: ['shoes', 'sneakers', 'fashion'],
    },
    {
      name: 'Stride BreezeWalk Slip-On Loafers', slug: 'stride-breezewalk-slip-on-loafers',
      description: 'Featherweight slip-on knit loafers with flexible memory-foam sole for effortless travel and daily office comfort.',
      highlights: ['Slip-on convenience', 'Memory-foam footbed', 'Breathable knit', 'Featherweight 190g'],
      price: 2199, mrp: 3199,
      images: [localImg('/images/products/stride-slipon-loafers.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Grey', 'Navy'], sizes: ['UK 7', 'UK 8', 'UK 9', 'UK 10'],
      variants: [
        { color: 'Grey', size: 'UK 8', stock: 12 }, { color: 'Grey', size: 'UK 9', stock: 10 },
        { color: 'Navy', size: 'UK 8', stock: 9 }, { color: 'Navy', size: 'UK 10', stock: 9 },
      ],
      stock: 40, sold: 185, tags: ['shoes', 'loafers', 'slip-on'],
    },
    {
      name: 'Stride AeroShell Windproof Bomber Jacket', slug: 'stride-aeroshell-windproof-bomber-jacket',
      description: 'Lightweight water-resistant bomber jacket with quilted lining, YKK metal zippers, and internal utility pocket.',
      highlights: ['Windproof & water-resistant', 'YKK zippers', 'Quilted lining', 'Ribbed cuffs'],
      price: 3499, mrp: 4999,
      images: [localImg('/images/products/stride-bomber-jacket.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Olive', 'Black'], sizes: ['S', 'M', 'L', 'XL'],
      variants: [
        { color: 'Olive', size: 'M', stock: 10 }, { color: 'Olive', size: 'L', stock: 10 },
        { color: 'Black', size: 'M', stock: 8 }, { color: 'Black', size: 'XL', stock: 8 },
      ],
      stock: 36, sold: 165, isFeatured: true, tags: ['jacket', 'bomber', 'outerwear'],
    },
    {
      name: 'Stride Supima Cotton Polo T-Shirt', slug: 'stride-supima-cotton-polo-t-shirt',
      description: 'Ultra-soft 220 GSM Supima cotton pique polo with tailored collar, breathable weave, and zero-shrink finish.',
      highlights: ['100% Supima cotton', '220 GSM pique', 'Breathable weave', 'Colorfast'],
      price: 1299, mrp: 1899,
      images: [localImg('/images/products/stride-polo-tee.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Emerald', 'White'], sizes: ['S', 'M', 'L', 'XL'],
      variants: [
        { color: 'Emerald', size: 'M', stock: 15 }, { color: 'Emerald', size: 'L', stock: 15 },
        { color: 'White', size: 'M', stock: 12 }, { color: 'White', size: 'L', stock: 12 },
      ],
      stock: 54, sold: 340, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['tshirt', 'polo', 'cotton'],
    },
    {
      name: 'Stride FlexFit Stretch Denim Jeans', slug: 'stride-flexfit-stretch-denim-jeans',
      description: 'Tapered slim-fit denim crafted with 2% elastane stretch cotton for unrestricted movement and all-day comfort.',
      highlights: ['2% comfort stretch', 'Tapered slim fit', 'Reinforced rivets', '5-pocket classic'],
      price: 2299, mrp: 3299,
      images: [localImg('/images/products/stride-denim-jeans.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Indigo', 'Charcoal'], sizes: ['30', '32', '34', '36'],
      variants: [
        { color: 'Indigo', size: '32', stock: 14 }, { color: 'Indigo', size: '34', stock: 12 },
        { color: 'Charcoal', size: '32', stock: 10 }, { color: 'Charcoal', size: '34', stock: 10 },
      ],
      stock: 46, sold: 210, tags: ['jeans', 'denim', 'apparel'],
    },
    {
      name: 'Stride MetroPack 22L Laptop Backpack', slug: 'stride-metropack-22l-laptop-backpack',
      description: 'Sleek water-repellent commuter backpack with padded 16-inch laptop compartment, hidden anti-theft pocket, and luggage strap.',
      highlights: ['Fits 16" laptop', 'Water-repellent', 'Anti-theft pocket', '22L capacity'],
      price: 2499, mrp: 3499,
      images: [localImg('/images/products/stride-daypack-backpack.jpg')],
      category: cat['fashion'], brand: brand['stride'],
      colors: ['Slate', 'Black'], variants: [{ color: 'Slate', stock: 18 }, { color: 'Black', stock: 22 }],
      stock: 40, sold: 275, tags: ['backpack', 'bag', 'commute'],
    },
    // Home & Living (+7 -> 10 total)
    {
      name: 'Haven BrewMaster Gooseneck Electric Kettle', slug: 'haven-brewmaster-gooseneck-electric-kettle',
      description: '1200W precision pour-over kettle with 1°C variable temperature control, hold-warm mode, and food-grade 304 stainless steel.',
      highlights: ['Precision gooseneck', '1°C temp control', '1200W quick boil', '304 stainless steel'],
      price: 2899, mrp: 3999,
      images: [localImg('/images/products/haven-kettle-electric.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 25, sold: 160, tags: ['kettle', 'kitchen', 'coffee'],
    },
    {
      name: 'Haven BambooPro Modular Desk Organizer', slug: 'haven-bamboopro-modular-desk-organizer',
      description: 'Handcrafted sustainable bamboo workspace organizer with phone stand, cable pass-through, and removable stationery trays.',
      highlights: ['Sustainable bamboo', 'Modular trays', 'Cable slot', 'Phone dock'],
      price: 1599, mrp: 2299,
      images: [localImg('/images/products/haven-desk-organizer.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 40, sold: 195, tags: ['desk', 'organizer', 'home office'],
    },
    {
      name: 'Haven SilkTouch 400TC Cotton Bedsheet Set', slug: 'haven-silktouch-400tc-cotton-bedsheet-set',
      description: 'Breathable 400-thread-count long-staple sateen cotton king bedsheet with 2 matching pillowcases in soothing sage.',
      highlights: ['400TC sateen cotton', 'King size + 2 shams', 'Fade-resistant', 'OEKO-TEX certified'],
      price: 2499, mrp: 3699,
      images: [localImg('/images/products/haven-linen-bedsheet.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      colors: ['Sage', 'Ivory'], variants: [{ color: 'Sage', stock: 18 }, { color: 'Ivory', stock: 16 }],
      stock: 34, sold: 210, tags: ['bedsheet', 'cotton', 'bedroom'],
    },
    {
      name: 'Haven MistZen Ultrasonic Aroma Diffuser', slug: 'haven-mistzen-ultrasonic-aroma-diffuser',
      description: '300ml whisper-quiet ultrasonic essential oil diffuser with 7-color warm ambient glow, timer presets, and auto shut-off.',
      highlights: ['300ml tank (10h mist)', 'Whisper-quiet', 'Auto shut-off', '7 ambient LEDs'],
      price: 1799, mrp: 2599,
      images: [localImg('/images/products/haven-aroma-diffuser.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 45, sold: 260, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['diffuser', 'aroma', 'decor'],
    },
    {
      name: 'Haven Artisan Matte Ceramic Mug Set (4 Pcs)', slug: 'haven-artisan-matte-ceramic-mug-set',
      description: 'Set of 4 handcrafted 350ml stoneware coffee mugs with matte speckled glaze. Microwave and dishwasher safe.',
      highlights: ['Set of 4 (350ml)', 'Stoneware ceramic', 'Microwave safe', 'Dishwasher safe'],
      price: 1199, mrp: 1699,
      images: [localImg('/images/products/haven-ceramic-mugs.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 50, sold: 310, tags: ['mugs', 'kitchen', 'ceramic'],
    },
    {
      name: 'Haven Minimalist Silent Sweep Wall Clock', slug: 'haven-minimalist-silent-sweep-wall-clock',
      description: '12-inch brushed aluminum wall clock with silent non-ticking quartz movement and high-contrast minimalist dial.',
      highlights: ['Silent sweep movement', '12-inch aluminum frame', 'High-contrast dial', 'Battery included'],
      price: 1399, mrp: 1999,
      images: [localImg('/images/products/haven-wall-clock.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      stock: 32, sold: 145, tags: ['clock', 'wall decor', 'minimalist'],
    },
    {
      name: 'Haven CloudKnit Weighted Throw Blanket', slug: 'haven-cloudknit-weighted-throw-blanket',
      description: 'Chunky hand-knitted 5kg breathable cotton weighted throw designed to reduce stress and promote deeper rest.',
      highlights: ['5kg even pressure', '100% breathable cotton', 'Bead-free knit', 'Machine washable'],
      price: 3299, mrp: 4799,
      images: [localImg('/images/products/haven-throw-blanket.jpg')],
      category: cat['home-living'], brand: brand['haven'],
      colors: ['Cream', 'Sage'], variants: [{ color: 'Cream', stock: 12 }, { color: 'Sage', stock: 12 }],
      stock: 24, sold: 130, tags: ['blanket', 'throw', 'sleep'],
    },
    // Sports (+7 -> 10 total)
    {
      name: 'Pulse IronCore Cast Kettlebell (12kg)', slug: 'pulse-ironcore-cast-kettlebell-12kg',
      description: 'Single-piece solid cast iron 12kg kettlebell with matte powder-coated finish, wide ergonomic handle, and flat rubberized base.',
      highlights: ['12kg solid cast iron', 'Powder-coated grip', 'Flat anti-roll base', 'Color-coded ring'],
      price: 2699, mrp: 3599,
      images: [localImg('/images/products/pulse-kettlebell-12kg.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      stock: 20, sold: 125, tags: ['kettlebell', 'gym', 'strength'],
    },
    {
      name: 'Pulse ProLoop Fabric Resistance Bands (Set of 5)', slug: 'pulse-proloop-fabric-resistance-bands',
      description: 'Non-slip woven cotton-latex resistance bands in 5 progressive tension levels (5 to 50 lbs) with mesh carry pouch.',
      highlights: ['5 progressive levels', 'Non-slip woven fabric', 'Won’t roll or snap', 'Carry pouch included'],
      price: 999, mrp: 1499,
      images: [localImg('/images/products/pulse-resistance-bands.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      stock: 70, sold: 410, isFlashSale: true, flashSaleEndsAt: flashEnd, tags: ['bands', 'fitness', 'workout'],
    },
    {
      name: 'Pulse SpeedBearings Weighted Jump Rope', slug: 'pulse-speedbearings-weighted-jump-rope',
      description: '360° dual ball-bearing skipping rope with adjustable steel cable, aluminum knurled handles, and removable 150g weights.',
      highlights: ['360° ball bearings', 'Adjustable steel cable', 'Knurled alloy handles', 'Removable weights'],
      price: 799, mrp: 1299,
      images: [localImg('/images/products/pulse-jump-rope.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      stock: 65, sold: 350, tags: ['jump rope', 'cardio', 'fitness'],
    },
    {
      name: 'Pulse DeepTissue Trigger Point Foam Roller', slug: 'pulse-deeptissue-trigger-point-foam-roller',
      description: 'Dual-zone 33cm high-density EVA foam roller engineered to release muscle knots, IT band tightness, and post-run soreness.',
      highlights: ['33cm high-density EVA', 'Dual-zone ridges', '150kg load rated', 'Post-workout recovery'],
      price: 1199, mrp: 1799,
      images: [localImg('/images/products/pulse-foam-roller.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      stock: 42, sold: 185, tags: ['foam roller', 'recovery', 'yoga'],
    },
    {
      name: 'Pulse HydroSteel Insulated Flask (1L)', slug: 'pulse-hydrosteel-insulated-flask-1l',
      description: 'Double-wall vacuum-insulated 18/8 stainless steel sports bottle keeping drinks ice cold for 24 hours or piping hot for 12 hours.',
      highlights: ['1L 18/8 stainless steel', '24h cold / 12h hot', 'Leak-proof sipper', 'BPA-free'],
      price: 1099, mrp: 1599,
      images: [localImg('/images/products/pulse-bottle-insulated.jpg')],
      category: cat['sports'], brand: brand['pulse'],
      colors: ['Emerald', 'Matte Black'], variants: [{ color: 'Emerald', stock: 30 }, { color: 'Matte Black', stock: 30 }],
      stock: 60, sold: 390, tags: ['bottle', 'hydration', 'outdoor'],
    },
    {
      name: 'Stride ProGrip Padded Cycling Gloves', slug: 'stride-progrip-padded-cycling-gloves',
      description: 'Half-finger cycling and gym gloves with shock-absorbing 5mm gel palm pads, breathable mesh back, and easy pull-tabs.',
      highlights: ['5mm gel palm pads', 'Breathable Lycra mesh', 'Microfiber thumb wipe', 'Quick pull-off loops'],
      price: 899, mrp: 1399,
      images: [localImg('/images/products/stride-cycling-gloves.jpg')],
      category: cat['sports'], brand: brand['stride'],
      colors: ['Black'], sizes: ['M', 'L', 'XL'],
      variants: [{ color: 'Black', size: 'M', stock: 15 }, { color: 'Black', size: 'L', stock: 20 }, { color: 'Black', size: 'XL', stock: 12 }],
      stock: 47, sold: 170, tags: ['gloves', 'cycling', 'gym'],
    },
    {
      name: 'Stride Vault 38L Gym & Travel Duffel Bag', slug: 'stride-vault-38l-gym-travel-duffel-bag',
      description: 'Spacious 38L water-resistant duffel with ventilated shoe tunnel, wet/dry laundry pocket, and padded shoulder strap.',
      highlights: ['38L capacity', 'Ventilated shoe pocket', 'Wet/dry divider', 'Padded strap'],
      price: 2199, mrp: 3199,
      images: [localImg('/images/products/stride-gym-duffel.jpg')],
      category: cat['sports'], brand: brand['stride'],
      colors: ['Charcoal', 'Navy'], variants: [{ color: 'Charcoal', stock: 16 }, { color: 'Navy', stock: 14 }],
      stock: 30, sold: 155, isFeatured: true, tags: ['duffel', 'gym bag', 'travel'],
    },
  ]);

  await Banner.create([
    {
      title: 'Sound that moves with you', subtitle: 'Up to 40% off flagship audio — this week only at FlashShop',
      image: localImg('/images/banners/banner-audio.jpg'), link: '/products?category=' + cat['electronics'], ctaText: 'Shop Audio', position: 'hero', order: 0,
    },
    {
      title: 'New season, new stride', subtitle: 'Fresh fits and footwear from ₹999',
      image: localImg('/images/banners/banner-fashion.jpg'), link: '/products?category=' + cat['fashion'], ctaText: 'Shop Fashion', position: 'hero', order: 1,
    },
  ]);

  await Coupon.create([
    {
      code: 'WELCOME10', description: '10% off your first order (max ₹500)',
      discountType: 'percent', discountValue: 10, minOrderAmount: 999, maxDiscount: 500,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
    {
      code: 'FREESHIP', description: 'Free standard shipping on orders ₹499+',
      discountType: 'free_shipping', discountValue: 0, minOrderAmount: 499,
      expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
  ]);

  // Seed authentic verified reviews for AI review summaries and ratings
  const earbuds = products.find((p) => p.slug === 'nova-airbeat-pro-wireless-earbuds');
  const smartwatch = products.find((p) => p.slug === 'pulse-vitals-x2-smartwatch');
  const shoes = products.find((p) => p.slug === 'stride-velocity-running-shoes');
  const pillow = products.find((p) => p.slug === 'haven-cloudrest-memory-foam-pillow');

  if (earbuds) {
    await Review.create([
      {
        product: earbuds._id,
        user: demo._id,
        rating: 5,
        title: 'Incredible hybrid ANC for frequent flights',
        comment: 'Took these on a 4-hour flight and the engine drone vanished completely. Battery life easily hit 32 hours with the case, and audio clarity on calls was studio grade.',
        isVerifiedPurchase: true,
        isApproved: true,
      },
      {
        product: earbuds._id,
        user: manager._id,
        rating: 4,
        title: 'Punchy bass, great comfort',
        comment: 'The soundstage is rich and immersive with clear treble. Touch sensors are responsive, though sensitive when adjusting in ear.',
        isApproved: true,
      },
    ]);
    await Review.recalcProductRating(earbuds._id);
  }

  if (smartwatch) {
    await Review.create([
      {
        product: smartwatch._id,
        user: demo._id,
        rating: 5,
        title: 'Stunning AMOLED & 13-day real battery',
        comment: 'Bright even under direct afternoon sunlight. The dual-band GPS tracks workouts with pin-point accuracy without needing my phone along.',
        isVerifiedPurchase: true,
        isApproved: true,
      },
      {
        product: smartwatch._id,
        user: seller._id,
        rating: 5,
        title: 'Best fitness companion for Android and iOS',
        comment: 'Heart rate and sleep tracking metrics match my medical chest strap closely. Premium feel on the wrist.',
        isApproved: true,
      },
    ]);
    await Review.recalcProductRating(smartwatch._id);
  }

  if (shoes) {
    await Review.create([
      {
        product: shoes._id,
        user: demo._id,
        rating: 5,
        title: 'Snappy carbon plate, shaved 45s off my 5k',
        comment: 'The nitrogen foam midsole provides effortless forward propulsion. Super lightweight and breathable engineered upper.',
        isApproved: true,
      },
      {
        product: shoes._id,
        user: manager._id,
        rating: 4,
        title: 'Fast daily racer, slightly snug toe box',
        comment: 'Superb energy return on tempo runs. If you have broader feet, definitely consider sizing up by a half size.',
        isApproved: true,
      },
    ]);
    await Review.recalcProductRating(shoes._id);
  }

  if (pillow) {
    await Review.create([
      {
        product: pillow._id,
        user: demo._id,
        rating: 5,
        title: 'Zero neck stiffness after day one',
        comment: 'The memory foam contours perfectly whether sleeping on back or side. The cooling gel layer keeps it cool through warm summer nights.',
        isApproved: true,
      },
    ]);
    await Review.recalcProductRating(pillow._id);
  }

  console.log('✅ Seed complete with FlashShop Multi-User Demo Accounts:');
  console.log('   👑 Admin    → admin@flashshop.com (or admin@luxora.shop)  / Admin@12345');
  console.log('   🛍️ Customer → demo@flashshop.com (or demo@luxora.shop)   / Demo@12345');
  console.log('   🏪 Seller   → seller@flashshop.com (or seller@luxora.shop) / Seller@12345');
  console.log('   👔 Manager  → manager@flashshop.com (or manager@luxora.shop) / Manager@12345');
  console.log('   🚚 Agent    → agent@flashshop.com / Agent@12345');
  console.log('   🎟️ Coupon   → WELCOME10');
};

const run = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    console.error('❌ MONGODB_URI or MONGO_URI is not set. Provide MongoDB connection string to seed.');
    process.exit(1);
  }
  await mongoose.connect(uri);
  await seedData();
  await mongoose.disconnect();
};

if (process.argv[1]?.replace(/\\/g, '/').endsWith('seed/seed.js')) {
  run().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
