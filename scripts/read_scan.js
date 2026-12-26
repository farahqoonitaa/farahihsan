#!/usr/bin/osascript -l JavaScript
// Recognises text on scanned PDF pages with macOS Vision. Runs offline; nothing leaves the computer.
// Usage: osascript -l JavaScript read_scan.js file.pdf 1,2,5
// Prints one JSON object per page: { page, boxes: [[text, confidence, x1, y1, x2, y2, height], ...] } in points, y downwards.
ObjC.import('Foundation');
ObjC.import('AppKit');
ObjC.import('PDFKit');
ObjC.import('Vision');

function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (doc.isNil()) throw new Error('PDF cannot be opened');
  const out = $.NSFileHandle.fileHandleWithStandardOutput;
  argv[1].split(',').map(Number).forEach(number => {
    const page = doc.pageAtIndex(number - 1);
    const box = page.boundsForBox($.kPDFDisplayBoxCropBox);
    const turned = page.rotation % 180 !== 0;
    const width = turned ? box.size.height : box.size.width;
    const height = turned ? box.size.width : box.size.height;
    // About 220 dpi for A4, enough for small table print
    const scale = 2600 / Math.max(width, height);
    const image = page.thumbnailOfSizeForBox($.NSMakeSize(width * scale, height * scale), $.kPDFDisplayBoxCropBox);
    const request = $.VNRecognizeTextRequest.alloc.init;
    request.recognitionLevel = 0;
    request.usesLanguageCorrection = false;
    request.recognitionLanguages = $(['en-US']);
    const handler = $.VNImageRequestHandler.alloc.initWithDataOptions(image.TIFFRepresentation, $({}));
    const boxes = [];
    if (handler.performRequestsError($([request]), null)) {
      const results = request.results;
      for (let i = 0; i < results.count; i++) {
        const o = results.objectAtIndex(i);
        const best = o.topCandidates(1);
        if (!best.count) continue;
        const c = best.objectAtIndex(0);
        const x = p => Math.round(p.x * width * 10) / 10;
        const y = p => Math.round((1 - p.y) * height * 10) / 10;
        boxes.push([ObjC.unwrap(c.string), Math.round(c.confidence * 100) / 100, x(o.bottomLeft), y(o.bottomLeft), x(o.bottomRight), y(o.bottomRight), Math.round(o.boundingBox.size.height * height * 10) / 10]);
      }
    }
    out.writeData($(JSON.stringify({ page: number, width, height, boxes }) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  });
}
