import { Extension, InputRule, Mark, markInputRule, markPasteRule, mergeAttributes } from '@tiptap/core';
import Highlight from '@tiptap/extension-highlight';
import HorizontalRule from '@tiptap/extension-horizontal-rule';
import Image from '@tiptap/extension-image';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { CharacterCount } from '@tiptap/extensions';
import StarterKit from '@tiptap/starter-kit';
import { cx } from 'class-variance-authority';

// AIHighlight, CustomKeymap, the resizable image and the horizontal rule's input
// rule come from novel 1.0.2 (Apache-2.0, https://github.com/steven-tey/novel),
// which has had no release since January 2025 and only works with Tiptap 2.

/** Highlights text that is wrapped in ==double equals signs==. */
const AIHighlight = Mark.create({
  name: 'ai-highlight',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-color') || element.style.backgroundColor,
        renderHTML: ({ color }) =>
          color
            ? { 'data-color': color, style: `background-color: ${color}; color: inherit` }
            : {},
      },
    };
  },
  parseHTML() {
    return [{ tag: 'mark' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0];
  },
  addKeyboardShortcuts() {
    return { 'Mod-Shift-h': () => this.editor.commands.toggleMark(this.name) };
  },
  addInputRules() {
    return [markInputRule({ find: /(?:^|\s)((?:==)((?:[^~=]+))(?:==))$/, type: this.type })];
  },
  addPasteRules() {
    return [markPasteRule({ find: /(?:^|\s)((?:==)((?:[^~=]+))(?:==))/g, type: this.type })];
  },
});

/** Select-all first selects the current block, then the whole message. */
const CustomKeymap = Extension.create({
  name: 'CustomKeymap',
  addKeyboardShortcuts() {
    return {
      'Mod-a': ({ editor }) => {
        const { from, to, $from, $to } = editor.state.selection;
        const start = $from.start();
        const end = $to.end();
        if (from <= start && to >= end) return false;
        return editor.commands.setTextSelection({ from: start, to: end });
      },
    };
  },
});

// Create a separate extension to handle exiting links on space
const ExitLinkOnSpace = Extension.create({
  name: 'exitLinkOnSpace',
  addKeyboardShortcuts() {
    return {
      Space: ({ editor }) => {
        if (editor.isActive('link')) {
          // Insert a space character first
          editor.commands.insertContent(' ');

          // Then explicitly unset the link mark
          editor.commands.unsetLink();

          return true;
        }
        return false;
      },
    };
  },
});

const tiptapImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), width: { default: null }, height: { default: null } };
  },
}).configure({
  allowBase64: true,
  HTMLAttributes: {
    class: cx('rounded-lg border border-muted'),
  },
});

const taskList = TaskList.configure({
  HTMLAttributes: {
    class: cx('not-prose pl-2 '),
  },
});

const taskItem = TaskItem.configure({
  HTMLAttributes: {
    class: cx('flex gap-2 items-start my-4'),
  },
  nested: true,
});

const horizontalRule = HorizontalRule.extend({
  addInputRules() {
    return [
      new InputRule({
        find: /^(?:---|—-|___\s|\*\*\*\s)$/u,
        handler: ({ state, range }) => {
          const { tr } = state;
          tr.insert(range.from - 1, this.type.create()).delete(
            tr.mapping.map(range.from),
            tr.mapping.map(range.to),
          );
        },
      }),
    ];
  },
}).configure({
  HTMLAttributes: {
    class: cx('mt-4 mb-6 border-t border-muted-foreground'),
  },
});

const starterKit = StarterKit.configure({
  bulletList: {
    HTMLAttributes: {
      class: cx('list-disc list-outside leading-2 -mt-2'),
    },
  },
  orderedList: {
    HTMLAttributes: {
      class: cx('list-decimal list-outside leading-2 -mt-2'),
    },
  },
  listItem: {
    HTMLAttributes: {
      class: cx('leading-normal -mb-2'),
    },
  },
  blockquote: {
    HTMLAttributes: {
      class: cx('border-l-2 border-primary'),
    },
  },
  heading: {
    levels: [1, 2, 3],
    HTMLAttributes: {
      class: cx('text-primary'),
    },
  },
  codeBlock: {
    HTMLAttributes: {
      class: cx('rounded-md bg-muted text-muted-foreground border p-5 font-mono font-medium'),
    },
  },
  code: {
    HTMLAttributes: {
      class: cx('rounded-md bg-muted  px-1.5 py-1 font-mono font-medium'),
      spellcheck: 'false',
    },
  },
  horizontalRule: false,
  dropcursor: {
    color: '#DBEAFE',
    width: 4,
  },
  gapcursor: false,
  link: {
    HTMLAttributes: {
      class: cx(
        'text-muted-foreground underline underline-offset-[3px] hover:text-primary transition-colors cursor-pointer',
      ),
    },
    openOnClick: false,
    autolink: true,
    linkOnPaste: true,
  },
  // Would add an empty paragraph to sent messages.
  trailingNode: false,
});

const characterCount = CharacterCount.configure();

export const defaultExtensions = [
  starterKit,
  ExitLinkOnSpace, // Add our custom extension to exit links on space
  tiptapImage,
  taskList,
  taskItem,
  horizontalRule,
  AIHighlight,
  characterCount,
  Highlight.configure({ multicolor: true }),
  TextStyle,
  Color,
  CustomKeymap,
];
