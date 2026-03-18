
import * as docx from 'docx';
import type { DocumentBlock, ParagraphBlock, ListBlock, TableBlock, HeaderBlock, FooterBlock, SeparatorBlock } from '../types';

const getAlignment = (alignment?: string): docx.AlignmentType | undefined => {
    switch (alignment) {
        case 'center': return docx.AlignmentType.CENTER;
        case 'right': return docx.AlignmentType.RIGHT;
        case 'justify': return docx.AlignmentType.JUSTIFIED;
        case 'left': return docx.AlignmentType.LEFT;
        default: return undefined;
    }
};

const createParagraph = (block: ParagraphBlock) => {
    return new docx.Paragraph({
        children: [
            new docx.TextRun({
                text: block.content,
                color: "000000", // Enforce Black color
                bold: !!block.is_bold,
                italics: !!block.is_italic,
                underline: block.is_underline ? { type: docx.UnderlineType.SINGLE } : undefined,
            })
        ],
        spacing: { after: 200 },
        alignment: getAlignment(block.alignment) ?? docx.AlignmentType.LEFT,
    });
};

const createHeader = (block: HeaderBlock) => {
    // Headers are often bold, but we respect the AI's detection if provided.
    // If AI provides is_bold=false, we trust it. If AI doesn't provide it, we default to block.is_bold (undefined -> false).
    // However, for headers specifically, if styling is absent, they often look like headers due to position/boldness.
    // Given "preserve formatting", we stick to what is extracted.
    
    return new docx.Paragraph({
        children: [
            new docx.TextRun({
                text: block.content,
                size: 20, // 10pt
                color: "000000",
                bold: !!block.is_bold, // Use detected boldness
                italics: !!block.is_italic,
                underline: block.is_underline ? { type: docx.UnderlineType.SINGLE } : undefined,
            })
        ],
        spacing: { after: 100, before: 100 },
        alignment: getAlignment(block.alignment) ?? docx.AlignmentType.CENTER,
        // Removed hardcoded border. AI will generate a 'separator' block if a line exists.
    });
};

const createFooter = (block: FooterBlock) => {
    return new docx.Paragraph({
        children: [
            new docx.TextRun({
                text: block.content,
                size: 18, // 9pt
                color: "000000",
                bold: !!block.is_bold,
                italics: !!block.is_italic,
                underline: block.is_underline ? { type: docx.UnderlineType.SINGLE } : undefined,
            })
        ],
        spacing: { before: 200, after: 100 },
        alignment: getAlignment(block.alignment) ?? docx.AlignmentType.CENTER,
    });
};

const createSeparator = (block: SeparatorBlock) => {
    let borderStyle = "single";
    switch(block.style) {
        case 'double': borderStyle = "double"; break;
        case 'dotted': borderStyle = "dotted"; break;
        case 'dashed': borderStyle = "dashed"; break;
        default: borderStyle = "single";
    }
    
    return new docx.Paragraph({
        border: {
            bottom: {
                color: "000000",
                space: 1,
                value: borderStyle as any, // Cast to match BorderStyle string values
                size: 6,
            }
        },
        spacing: { before: 50, after: 50 },
        children: [], // Empty paragraph with border
    });
};

const createList = (block: ListBlock, useColoredBullets: boolean, listEmojiIndex: number) => {
    const listMarkerRegex = /^\s*(\*|\-|\•|\d+\.|[a-zA-Z][\.\)])\s+/;
    const bulletEmojis = [
        '✨', '⭐', '✅', '💡', '🎉', '🚀', '🌼', '🌿',
        '🍎', '🍊', '🍓', '🍍', '🍒', '🍇', '🍉', '🍌', '🥭', '🥝',
        '🧁', '☕', '🍕', '🍔', '🍟', '🍣', '🍦', '🍩', '🍪', '🍫',
        '📚', '📝', '✏️', '🎨', '🧩', '🔬', '🎓', '📏', '📐', '🧠',
        '✈️', '🌍', '🗺️', '🏞️', '🏖️', '🏠', '🏙️', '🗼', '🗽', '🕌',
        '🎁', '🎈', '🎊', '🎀', '🗓️', '🔔', '💌', '💯',
        '📎', '📁', '📊', '📌', '🖊️', '✂️',
        '💻', '📱', '⚙️', '🔧', '💾',
        '🔑', '🛍️', '🧺', '🕰️', '🛋️', '🧹', '🍽️', '🔦', '🔋', '🖼️', '🪑', '📺',
    ]; 
    
    const chosenEmoji = bulletEmojis[listEmojiIndex % bulletEmojis.length];

    return block.items.map(item => {
        const hasExistingMarker = listMarkerRegex.test(item);
        const paragraphOptions: docx.IParagraphOptions = {
            spacing: { after: 100 },
        };

        if (useColoredBullets && !hasExistingMarker) {
            const children: docx.TextRun[] = [];
            children.push(
                new docx.TextRun({
                    text: `${chosenEmoji} `,
                })
            );
            children.push(new docx.TextRun({
                text: item.trim(),
                color: "000000" // Enforce Black color for text
            }));

            paragraphOptions.children = children;
            paragraphOptions.indent = { left: docx.convertInchesToTwip(0.25) };
            
        } else {
            paragraphOptions.children = [
                new docx.TextRun({
                    text: item,
                    color: "000000" // Enforce Black color
                })
            ];
            
            paragraphOptions.indent = {
                left: docx.convertInchesToTwip(0.5),
                hanging: docx.convertInchesToTwip(0.25),
            };
        }
        
        return new docx.Paragraph(paragraphOptions);
    });
};

const createTable = (block: TableBlock) => {
    if (block.data.length === 0) return null;

    const tableRows = block.data.map(rowData => {
        const tableCells = rowData.map(cellData => {
            return new docx.TableCell({
                children: [new docx.Paragraph({
                    children: [
                        new docx.TextRun({
                            text: cellData,
                            color: "000000",
                        })
                    ],
                    alignment: docx.AlignmentType.LEFT
                })],
                verticalAlign: docx.VerticalAlign.CENTER,
            });
        });
        return new docx.TableRow({
            children: tableCells,
        });
    });

    return new docx.Table({
        rows: tableRows,
        width: {
            size: 100,
            type: docx.WidthType.PERCENTAGE,
        },
        borders: {
            top: { style: "single", size: 1, color: "000000" },
            bottom: { style: "single", size: 1, color: "000000" },
            left: { style: "single", size: 1, color: "000000" },
            right: { style: "single", size: 1, color: "000000" },
            insideHorizontal: { style: "single", size: 1, color: "000000" },
            insideVertical: { style: "single", size: 1, color: "000000" },
        },
    });
};

export const generateDocx = async (blocks: DocumentBlock[], useColoredBullets: boolean, startPageNumber: number = 1): Promise<Blob> => {
    const docChildren: (docx.Paragraph | docx.Table)[] = [];
    let currentEmojiIndex = 0;

    blocks.forEach(block => {
        switch (block.type) {
            case 'header':
                docChildren.push(createHeader(block as HeaderBlock));
                break;
            case 'footer':
                docChildren.push(createFooter(block as FooterBlock));
                break;
            case 'paragraph':
                docChildren.push(createParagraph(block as ParagraphBlock));
                break;
            case 'separator':
                docChildren.push(createSeparator(block as SeparatorBlock));
                break;
            case 'list':
                const listItems = createList(block as ListBlock, useColoredBullets, currentEmojiIndex);
                docChildren.push(...listItems);
                if (useColoredBullets) {
                    currentEmojiIndex++; 
                }
                docChildren.push(new docx.Paragraph({ text: "", spacing: { after: 200 } }));
                break;
            case 'table':
                const table = createTable(block as TableBlock);
                if (table) {
                    docChildren.push(table);
                    docChildren.push(new docx.Paragraph({ text: "", spacing: { after: 200 } }));
                }
                break;
            case 'page_break':
                docChildren.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
                break;
            default:
                break;
        }
    });

    const doc = new docx.Document({
        sections: [{
            properties: {
                page: {
                    size: {
                        width: docx.convertMillimetersToTwip(210),
                        height: docx.convertMillimetersToTwip(297),
                    },
                    margin: {
                        top: docx.convertInchesToTwip(1),
                        right: docx.convertInchesToTwip(1),
                        bottom: docx.convertInchesToTwip(1),
                        left: docx.convertInchesToTwip(1),
                    },
                    pageNumbers: {
                        start: startPageNumber,
                        formatType: docx.NumberFormat.DECIMAL,
                    },
                },
            },
            footers: {
                default: new docx.Footer({
                    children: [
                        new docx.Paragraph({
                            alignment: docx.AlignmentType.CENTER,
                            children: [
                                new docx.TextRun({
                                    children: ["পৃষ্ঠা ", docx.PageNumber.CURRENT, " / ", docx.PageNumber.TOTAL_PAGES],
                                    size: 20, // 10pt
                                    color: "000000",
                                }),
                            ],
                            border: {
                                top: {
                                    style: "single",
                                    size: 1,
                                    color: "CCCCCC",
                                    space: 10,
                                }
                            }
                        }),
                    ],
                }),
            },
            children: docChildren,
        }],
    });

    return docx.Packer.toBlob(doc);
};
