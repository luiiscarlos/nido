import { useState } from "react";
import { Popover, Tooltip } from "radix-ui";
import { Smile } from "lucide-react";
import { type Text, t } from "./i18n";
import { Tip, btn, menuBox } from "./components/ui";

// A short list of the ones people reach for. Plain characters: they travel in the text.
const groups: { name: Text; emojis: string }[] = [
  { name: "Caras", emojis: "😀😃😄😁😆😅😂🤣🙂😉😊😇🥰😍😘😋😎🤩🥳😏😌😴🤔😐😶🙄😬😢😭😤😡🥺😱🤯😳🤗🙃😷🤒" },
  { name: "Gestos", emojis: "👍👎👌✌️🤞🤝👏🙌🙏💪👋🤚✋👀🧠🫶🤷‍♂️🤷‍♀️🙋‍♂️🙋‍♀️" },
  { name: "Corazones y símbolos", emojis: "❤️🧡💛💚💙💜🖤🤍💔💕🔥✨⭐🌟💯✅❌⚠️❓❗➕➖➡️⬅️⬆️⬇️🔔" },
  { name: "Objetos y naturaleza", emojis: "🎉🎊🎁🎂🍕🍔☕🍻🍷🌞🌙⛅🌧️🌈🌸🌳🐶🐱🚗✈️🏠💼📎📅📌📞💻📧📷💡🔑🔒" },
];

/** Splits into the characters a person sees, so that the ones made of several stay whole. */
const each = (text: string) => [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].map((s) => s.segment);

/** A button that opens the emojis. `onPick` runs once it is closed, for it to put the emoji in. */
export function EmojiButton({ disabled, onPick, tabIndex, className = btn.icon }: { disabled?: boolean; onPick: (emoji: string) => void; tabIndex?: number; className?: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip.Root>
        <Tooltip.Trigger asChild>
          <Popover.Trigger className={className} aria-label={t("Emojis")} disabled={disabled} tabIndex={tabIndex}>
            <Smile size={16} aria-hidden />
          </Popover.Trigger>
        </Tooltip.Trigger>
        {!open && <Tip>{t("Emojis")}</Tip>}
      </Tooltip.Root>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          aria-label={t("Emojis")}
          // Opens from its button.
          className={`${menuBox} max-h-72 origin-(--radix-popover-content-transform-origin) data-[state=open]:[animation:pop-in_120ms_var(--ease-nido)]`}
          style={{ width: 316 }}
          // The message gets the focus back, and then the emoji goes in.
          onCloseAutoFocus={(e) => {
            if (picked === null) return;
            e.preventDefault();
            const emoji = picked;
            setPicked(null);
            onPick(emoji);
          }}
        >
          {groups.map((g) => (
            <section key={g.name} className="pb-1.5">
              <h3 className="px-2 pb-1 pt-1.5 text-xs text-subtle-foreground">{t(g.name)}</h3>
              <div className="grid grid-cols-8">
                {each(g.emojis).map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={emoji}
                    className="grid size-9 place-items-center rounded-lg text-[19px] hover:bg-accent focus-visible:rounded-lg"
                    onClick={() => { setPicked(emoji); setOpen(false); }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </section>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
