const sharp = require('sharp');
const fs = require('fs');
const OpenAI = require('openai');
const axios = require('axios');
const {
  MultiFormatReader,
  BarcodeFormat,
  DecodeHintType,
  RGBLuminanceSource,
  BinaryBitmap,
  HybridBinarizer
} = require('@zxing/library');

async function tryDecode(buffer) {
  try {
    const { data, info } = await sharp(buffer)
      .raw()
      .ensureAlpha()
      .toBuffer({ resolveWithObject: true });

    const luminance = new RGBLuminanceSource(data, info.width, info.height);
    const binaryBitmap = new BinaryBitmap(new HybridBinarizer(luminance));
    const reader = new MultiFormatReader();
    const hints = new Map();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, [
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.EAN_13,
      BarcodeFormat.CODE_128,
      BarcodeFormat.ITF
    ]);
    hints.set(DecodeHintType.TRY_HARDER, true);
    hints.set(DecodeHintType.ALSO_INVERTED, true); // Try detecting white-on-black barcodes
    reader.setHints(hints);
    return reader.decode(binaryBitmap);
  } catch (err) {
    return null;
  }
}

async function scanBarcode(originalBuffer) {
  // Strategy 1: Standard clean (grayscale) - Best for good images
  let processed = await sharp(originalBuffer).grayscale().toBuffer();
  let result = await tryDecode(processed);
  if (result) return result;

  // Strategy 2: High Res + Sharpen - Good for blurry/small barcodes
  processed = await sharp(originalBuffer).resize({ width: 2000 }).grayscale().normalize().sharpen().toBuffer();
  result = await tryDecode(processed);
  if (result) return result;

  // Strategy 3: Thresholding - Good for low contrast
  processed = await sharp(originalBuffer).resize({ width: 1200 }).grayscale().threshold(128).toBuffer();
  result = await tryDecode(processed);
  if (result) return result;

  // Strategy 4: Rotate 90 degrees - In case orientation is wrong
  processed = await sharp(originalBuffer).rotate(90).grayscale().toBuffer();
  result = await tryDecode(processed);
  
  return result;
}

// Helper to get product data from public APIs
async function fetchProductDetails(upc) {
  try {
    // Try OpenFoodFacts first (Best for food/groceries)
    const offRes = await axios.get(`https://world.openfoodfacts.org/api/v0/product/${upc}.json`);
    if (offRes.data && offRes.data.status === 1) {
      const p = offRes.data.product;
      return {
        found: true,
        name: p.product_name,
        brand: p.brands,
        image: p.image_url,
        source: 'OpenFoodFacts'
      };
    }

    // Fallback: UPCItemDB (General items, free trial)
    const upcDbRes = await axios.get(`https://api.upcitemdb.com/prod/trial/lookup?upc=${upc}`);
    if (upcDbRes.data && upcDbRes.data.items && upcDbRes.data.items.length > 0) {
      const item = upcDbRes.data.items[0];
      return {
        found: true,
        name: item.title,
        brand: item.brand,
        image: item.images[0],
        source: 'UPCItemDB'
      };
    }
  } catch (err) {
    console.log('Error fetching product metadata:', err.message);
  }
  return { found: false };
}

module.exports = {
  chat: async function(req, res) {
    req.file('image').upload({ maxBytes: 5 * 1024 * 1024 }, async (err, uploadedFiles) => {
      if (err) return res.serverError(err);
      
      if (uploadedFiles.length > 0) {
        try {
          const buffer = fs.readFileSync(uploadedFiles[0].fd);
          
          // Use the robust multi-strategy scanner
          const result = await scanBarcode(buffer);
          
          if (!result) {
            throw new Error('No barcode detected');
          }

          const upcCode = result.getText();

          await Scan.create({ upc: upcCode, confidence: 'high' });

          // Fetch real product info
          const productInfo = await fetchProductDetails(upcCode);
          let replyText = `I scanned UPC ${upcCode}.`;

          if (productInfo.found) {
            replyText += ` It looks like **${productInfo.brand || ''} ${productInfo.name}**.`;
            
            // Ask OpenAI to describe it nicely
            if (sails.config.custom.openAIKey) {
                const openai = new OpenAI({ apiKey: sails.config.custom.openAIKey });
                const completion = await openai.chat.completions.create({
                  messages: [
                    { role: "system", content: "You are a helpful shopping assistant." },
                    { role: "user", content: `The user just scanned a product with UPC ${upcCode}. The database says it is "${productInfo.brand} ${productInfo.name}". Please write a short, friendly response confirming what it is and mentioning 1 interesting fact or asking if they like it.` }
                  ],
                  model: "gpt-3.5-turbo",
                });
                replyText = completion.choices[0].message.content;
            }
          } else {
            replyText += " I couldn't find details for this exact product in the public database, but it's definitely a valid barcode!";
          }

          // Save chat log
          await ChatLog.create({ userMessage: `Scanned UPC: ${upcCode}`, botResponse: replyText });

          return res.json({ success: true, upc: upcCode, botReply: replyText, product: productInfo });
        } catch (e) {
          console.error(e);
          return res.status(422).json({ success: false, message: 'Could not decode UPC from image. Please try a clearer image.' });
        }
      } else {
        try {
          const userText = req.body.text || '';
          if (!userText) {
            return res.badRequest({ error: 'No message provided' });
          }

          // Canned reply for text messages
          let botReply;
          if (sails.config.custom.openAIKey) {
            try {
              const openai = new OpenAI({ apiKey: sails.config.custom.openAIKey });
              const completion = await openai.chat.completions.create({
                messages: [{ role: "user", content: userText }],
                model: "gpt-3.5-turbo",
              });
              botReply = completion.choices[0].message.content;
            } catch (aiError) {
              console.error('OpenAI Error:', aiError);
              botReply = "I'm having trouble thinking right now. Please try again later.";
            }
          } else {
            botReply = `You said: "${userText}". I'm still learning and will get smarter soon! (Set OPENAI_API_KEY environment variable to enable AI)`;
          }

          await ChatLog.create({ userMessage: userText, botResponse: botReply });

          return res.json({ success: true, botReply });
        } catch (e) {
          console.error(e);
          return res.serverError(e);
        }
      }
    });
  }
};
