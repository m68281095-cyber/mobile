import type { DocumentBlock } from './geminiOcr';

export function buildDocxHtml(
  blocks: DocumentBlock[],
  useColoredBullets: boolean,
  fileName: string,
): string {
  const blocksJson = JSON.stringify(blocks).replace(/\\/g, '\\\\').replace(/`/g, '\\`');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body>
<script src="https://unpkg.com/docx@8.5.0/build/index.js"><\/script>
<script>
(async function() {
  try {
    var blocks = ${JSON.stringify(blocks)};
    var useColoredBullets = ${useColoredBullets ? 'true' : 'false'};
    var d = docx;

    var bulletEmojis = [
      '✨','⭐','✅','💡','🎉','🚀','🌼','🌿','🍎','🍊','🍓','🍍','🍒','🍇',
      '🍉','🍌','🥭','🥝','🧁','☕','🍕','🍔','🍟','🍣','🍦','🍩','🍪','🍫',
      '📚','📝','✏️','🎨','🧩','🔬','🎓','📏','📐','🧠','✈️','🌍','🗺️','🏞️',
    ];

    var getAlignment = function(a) {
      if (a === 'center') return d.AlignmentType.CENTER;
      if (a === 'right') return d.AlignmentType.RIGHT;
      if (a === 'justify') return d.AlignmentType.JUSTIFIED;
      return d.AlignmentType.LEFT;
    };

    var createParagraph = function(block) {
      return new d.Paragraph({
        children: [new d.TextRun({
          text: block.content || '',
          color: '000000',
          bold: !!block.is_bold,
          italics: !!block.is_italic,
          underline: block.is_underline ? {type: d.UnderlineType.SINGLE} : undefined,
        })],
        spacing: {after: 200},
        alignment: getAlignment(block.alignment),
      });
    };

    var createHeader = function(block) {
      return new d.Paragraph({
        children: [new d.TextRun({
          text: block.content || '',
          size: 20,
          color: '000000',
          bold: !!block.is_bold,
          italics: !!block.is_italic,
          underline: block.is_underline ? {type: d.UnderlineType.SINGLE} : undefined,
        })],
        spacing: {after: 100, before: 100},
        alignment: getAlignment(block.alignment || 'center'),
      });
    };

    var createFooter = function(block) {
      return new d.Paragraph({
        children: [new d.TextRun({
          text: block.content || '',
          size: 18,
          color: '000000',
          bold: !!block.is_bold,
          italics: !!block.is_italic,
          underline: block.is_underline ? {type: d.UnderlineType.SINGLE} : undefined,
        })],
        spacing: {before: 200, after: 100},
        alignment: getAlignment(block.alignment || 'center'),
      });
    };

    var createSeparator = function(block) {
      var borderStyle = 'single';
      if (block.style === 'double') borderStyle = 'double';
      else if (block.style === 'dotted') borderStyle = 'dotted';
      else if (block.style === 'dashed') borderStyle = 'dashed';
      return new d.Paragraph({
        border: {bottom: {color: '000000', space: 1, value: borderStyle, size: 6}},
        spacing: {before: 50, after: 50},
        children: [],
      });
    };

    var createList = function(block, emojiIndex) {
      var listMarkerRegex = /^\\s*(\\*|\\-|•|\\d+\\.|[a-zA-Z][\\.\)])\\s+/;
      var chosenEmoji = bulletEmojis[emojiIndex % bulletEmojis.length];
      return (block.items || []).map(function(item) {
        var hasMarker = listMarkerRegex.test(item);
        var opts = {spacing: {after: 100}};
        if (useColoredBullets && !hasMarker) {
          opts.children = [
            new d.TextRun({text: chosenEmoji + ' '}),
            new d.TextRun({text: item.trim(), color: '000000'}),
          ];
          opts.indent = {left: d.convertInchesToTwip(0.25)};
        } else {
          opts.children = [new d.TextRun({text: item, color: '000000'})];
          opts.indent = {left: d.convertInchesToTwip(0.5), hanging: d.convertInchesToTwip(0.25)};
        }
        return new d.Paragraph(opts);
      });
    };

    var createTable = function(block) {
      if (!block.data || block.data.length === 0) return null;
      var rows = block.data.map(function(rowData) {
        var cells = rowData.map(function(cellData) {
          return new d.TableCell({
            children: [new d.Paragraph({
              children: [new d.TextRun({text: cellData, color: '000000'})],
              alignment: d.AlignmentType.LEFT,
            })],
            verticalAlign: d.VerticalAlign.CENTER,
          });
        });
        return new d.TableRow({children: cells});
      });
      return new d.Table({
        rows: rows,
        width: {size: 100, type: d.WidthType.PERCENTAGE},
        borders: {
          top: {style: 'single', size: 1, color: '000000'},
          bottom: {style: 'single', size: 1, color: '000000'},
          left: {style: 'single', size: 1, color: '000000'},
          right: {style: 'single', size: 1, color: '000000'},
          insideHorizontal: {style: 'single', size: 1, color: '000000'},
          insideVertical: {style: 'single', size: 1, color: '000000'},
        },
      });
    };

    var docChildren = [];
    var emojiIndex = 0;

    for (var i = 0; i < blocks.length; i++) {
      var block = blocks[i];
      switch (block.type) {
        case 'header':
          docChildren.push(createHeader(block));
          break;
        case 'footer':
          docChildren.push(createFooter(block));
          break;
        case 'paragraph':
          docChildren.push(createParagraph(block));
          break;
        case 'separator':
          docChildren.push(createSeparator(block));
          break;
        case 'list':
          var listItems = createList(block, emojiIndex);
          listItems.forEach(function(p){ docChildren.push(p); });
          if (useColoredBullets) emojiIndex++;
          docChildren.push(new d.Paragraph({text: '', spacing: {after: 200}}));
          break;
        case 'table':
          var tbl = createTable(block);
          if (tbl) {
            docChildren.push(tbl);
            docChildren.push(new d.Paragraph({text: '', spacing: {after: 200}}));
          }
          break;
        case 'page_break':
          docChildren.push(new d.Paragraph({children: [new d.PageBreak()]}));
          break;
        default:
          break;
      }
    }

    var doc = new d.Document({
      sections: [{
        properties: {
          page: {
            size: {
              width: d.convertMillimetersToTwip(210),
              height: d.convertMillimetersToTwip(297),
            },
            margin: {
              top: d.convertInchesToTwip(1),
              right: d.convertInchesToTwip(1),
              bottom: d.convertInchesToTwip(1),
              left: d.convertInchesToTwip(1),
            },
            pageNumbers: {start: 1, formatType: d.NumberFormat.DECIMAL},
          },
        },
        footers: {
          default: new d.Footer({
            children: [new d.Paragraph({
              alignment: d.AlignmentType.CENTER,
              children: [new d.TextRun({
                children: ['পৃষ্ঠা ', d.PageNumber.CURRENT, ' / ', d.PageNumber.TOTAL_PAGES],
                size: 20,
                color: '000000',
              })],
              border: {top: {style: 'single', size: 1, color: 'CCCCCC', space: 10}},
            })],
          }),
        },
        children: docChildren,
      }],
    });

    var base64 = await d.Packer.toBase64String(doc);
    window.ReactNativeWebView.postMessage(JSON.stringify({type: 'done', data: base64}));
  } catch(e) {
    window.ReactNativeWebView.postMessage(JSON.stringify({type: 'error', message: String(e)}));
  }
})();
<\/script>
</body>
</html>`;
}
