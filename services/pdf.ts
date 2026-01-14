
import { jsPDF } from "jspdf";

// Initialize PDF.js
const pdfjsLib = window.pdfjsLib;
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/**
 * Extracts pages and forces them into a high-resolution 16:9 landscape container.
 */
export async function extractPagesAsImages(file: File): Promise<string[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const images: string[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const scale = 3.5;
    const viewport = page.getViewport({ scale }); 
    
    const origW = viewport.width;
    const origH = viewport.height;

    const targetRatio = 16 / 9;
    let canvasW, canvasH;
    
    if (origW / origH > targetRatio) {
      canvasW = origW;
      canvasH = origW / targetRatio;
    } else {
      canvasH = origH;
      canvasW = origH * targetRatio;
    }

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;
    
    canvas.width = canvasW;
    canvas.height = canvasH;
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';

    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvasW, canvasH);

    const offsetX = (canvasW - origW) / 2;
    const offsetY = (canvasH - origH) / 2;

    await page.render({ 
      canvasContext: context, 
      viewport: viewport,
      transform: [1, 0, 0, 1, offsetX, offsetY]
    }).promise;

    images.push(canvas.toDataURL('image/png'));
  }

  return images;
}

/**
 * Extracts a 16:9 patch from the bottom-right corner for targeted processing.
 */
export async function getBottomRightPatch(base64Image: string): Promise<{ patch: string, x: number, y: number, width: number, height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Take a patch that is 30% of the width, and maintained at 16:9 ratio
      const patchWidth = img.width * 0.3;
      const patchHeight = patchWidth / (16 / 9);
      
      const x = img.width - patchWidth;
      const y = img.height - patchHeight;

      canvas.width = patchWidth;
      canvas.height = patchHeight;

      ctx.drawImage(img, x, y, patchWidth, patchHeight, 0, 0, patchWidth, patchHeight);
      resolve({
        patch: canvas.toDataURL('image/png'),
        x, y, width: patchWidth, height: patchHeight
      });
    };
    img.src = base64Image;
  });
}

/**
 * Merges a processed patch back onto the original high-res page image.
 */
export async function applyPatchToImage(originalBase64: string, patchBase64: string, x: number, y: number, width: number, height: number): Promise<string> {
  return new Promise((resolve) => {
    const originalImg = new Image();
    originalImg.onload = () => {
      const patchImg = new Image();
      patchImg.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = originalImg.width;
        canvas.height = originalImg.height;

        // Draw original (bit-perfect preservation of everything else)
        ctx.drawImage(originalImg, 0, 0);
        
        // Overlay cleaned patch
        ctx.drawImage(patchImg, x, y, width, height);
        
        resolve(canvas.toDataURL('image/png'));
      };
      patchImg.src = patchBase64;
    };
    originalImg.src = originalBase64;
  });
}

/**
 * Creates a high-definition PDF where every page is strictly 16:9 landscape.
 */
export async function createPdfFromImages(images: string[]): Promise<Blob> {
  if (images.length === 0) throw new Error("No images to create PDF");

  const pdf = new jsPDF({
    orientation: 'l',
    unit: 'px',
    compress: true
  });

  for (let i = 0; i < images.length; i++) {
    const imgData = images[i];
    
    const img = await new Promise<HTMLImageElement>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.src = imgData;
    });

    const width = img.width;
    const height = img.height;

    if (i > 0) {
      pdf.addPage([width, height], 'l');
    } else {
      pdf.deletePage(1);
      pdf.addPage([width, height], 'l');
    }

    pdf.addImage(imgData, 'PNG', 0, 0, width, height, undefined, 'FAST');
  }

  return pdf.output('blob');
}
