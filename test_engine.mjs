import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

async function run() {
  console.log('Testing PDF Document creation...');
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([600, 800]);
  page.drawText('Hello Briss Web', { x: 50, y: 700, size: 24, font, color: rgb(0, 0, 0) });
  const bytes = await doc.save();
  console.log('PDF Generated successfully, byte size:', bytes.length);

  const loaded = await PDFDocument.load(bytes);
  console.log('PDF Loaded with pdf-lib, pages count:', loaded.getPageCount());
}

run().catch(console.error);
