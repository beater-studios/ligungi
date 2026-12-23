// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { EMAIL_MAX_LENGTH, isValidEmail, suggestEmail } from '@ligungi/protocol';
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';

/**
 * Shared form building blocks. Every screen uses these instead of raw markup, so spacing, alignment and states
 * stay consistent. They render lila's form classes plus ligungi's own (see the design system page at /design).
 */

interface FieldProps {
  readonly label?: ComponentChildren;
  /** Id of the control the label points to. Without it the label is plain text (for option groups). */
  readonly htmlFor?: string;
  readonly help?: ComponentChildren;
  /** Marks the control in red (lila's `is-invalid`), with the error said under it. */
  readonly invalid?: boolean;
  readonly children: ComponentChildren;
}

export const Field = ({ label, htmlFor, help, invalid = false, children }: FieldProps) => (
  <div class={`form-group ligungi-field${invalid ? ' is-invalid' : ''}`}>
    {label !== undefined &&
      (htmlFor ? (
        <label class="form-label" for={htmlFor}>
          {label}
        </label>
      ) : (
        <span class="form-label">{label}</span>
      ))}
    {children}
    {help !== undefined && <small class="form-help">{help}</small>}
  </div>
);

export const FieldRow = ({ children }: { children: ComponentChildren }) => <div class="ligungi-field-row">{children}</div>;

export interface Option<T> {
  readonly value: T;
  readonly label: ComponentChildren;
  readonly disabled?: boolean;
  readonly title?: string;
}

interface SelectProps<T> {
  readonly id?: string;
  readonly value: T;
  readonly options: readonly Option<T>[];
  readonly onChange: (value: T) => void;
  readonly ariaLabel?: string;
}

export const Select = <T,>({ id, value, options, onChange, ariaLabel }: SelectProps<T>) => (
  <select
    id={id}
    class="form-control ligungi-select"
    aria-label={ariaLabel}
    value={String(value)}
    onChange={(event) => {
      const selected = options.find((option) => String(option.value) === (event.target as HTMLSelectElement).value);
      if (selected) onChange(selected.value);
    }}
  >
    {options.map((option) => (
      <option key={String(option.value)} value={String(option.value)} disabled={option.disabled}>
        {option.label}
      </option>
    ))}
  </select>
);

interface CheckboxProps {
  readonly id: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label: ComponentChildren;
  readonly help?: ComponentChildren;
  readonly disabled?: boolean;
  readonly title?: string;
}

export const Checkbox = ({ id, checked, onChange, label, help, disabled = false, title }: CheckboxProps) => (
  <div class={`form-group ligungi-check${disabled ? ' is-disabled' : ''}`} title={title}>
    <input type="checkbox" id={id} checked={checked} disabled={disabled} onChange={(event) => onChange((event.target as HTMLInputElement).checked)} />
    <label for={id}>{label}</label>
    {help !== undefined && <small class="form-help">{help}</small>}
  </div>
);

interface RadioGroupProps<T> {
  /** Shared `name` of the inputs, also the prefix of their ids (`${name}-${value}`). */
  readonly name: string;
  readonly value: T;
  readonly options: readonly Option<T>[];
  readonly onChange: (value: T) => void;
}

export const RadioGroup = <T,>({ name, value, options, onChange }: RadioGroupProps<T>) => (
  <group class="radio">
    {options.map((option) => {
      const id = `${name}-${String(option.value)}`;
      return (
        <div key={id} title={option.title}>
          <input type="radio" id={id} name={name} checked={option.value === value} disabled={option.disabled} onChange={() => onChange(option.value)} />
          <label for={id}>{option.label}</label>
        </div>
      );
    })}
  </group>
);

export interface CardOption<T> extends Option<T> {
  /** Big text over the label, such as a level number. */
  readonly badge?: ComponentChildren;
  readonly icon?: ComponentChildren;
  /** One line under the label. */
  readonly hint?: ComponentChildren;
  /** Small text beside the label, such as who made the option. */
  readonly byline?: ComponentChildren;
}

interface OptionCardsProps<T> {
  /** Shared `name` of the inputs, also the prefix of their ids (`${name}-${value}`). */
  readonly name: string;
  readonly legend: ComponentChildren;
  /** Null when none of the options is the current one. */
  readonly value: T | null;
  readonly options: readonly CardOption<T>[];
  readonly onChange: (value: T) => void;
  readonly help?: ComponentChildren;
  /** `cards` stack into rows on phones, `row` stays side by side, `segmented` is a compact switch. */
  readonly layout?: 'cards' | 'row' | 'segmented';
  /** Keeps the legend for screen readers only, when a heading right above already names the choice. */
  readonly hideLegend?: boolean;
}

/** One choice among a few, as cards: native radio inputs, so the keyboard and screen readers treat it as a group. */
export const OptionCards = <T,>({ name, legend, value, options, onChange, help, layout = 'cards', hideLegend = false }: OptionCardsProps<T>) => (
  <fieldset class={`ligungi-choice ligungi-choice--${layout}`}>
    <legend class={`ligungi-choice__legend${hideLegend ? ' ligungi-sr-only' : ''}`}>{legend}</legend>
    <div class="ligungi-choice__options">
      {options.map((option) => {
        const id = `${name}-${String(option.value)}`;
        const checked = option.value === value;
        return (
          <label key={id} for={id} class={`ligungi-choice__option${checked ? ' is-checked' : ''}${option.disabled ? ' is-disabled' : ''}`} title={option.title}>
            <input
              class="ligungi-choice__input"
              type="radio"
              id={id}
              name={name}
              checked={checked}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
            />
            {option.badge !== undefined && <span class="ligungi-choice__badge">{option.badge}</span>}
            {option.icon}
            <span class="ligungi-choice__text">
              <span class="ligungi-choice__label">
                {option.label}
                {option.byline !== undefined && <small class="ligungi-choice__byline">{option.byline}</small>}
              </span>
              {option.hint !== undefined && <span class="ligungi-choice__hint">{option.hint}</span>}
            </span>
          </label>
        );
      })}
    </div>
    {help !== undefined && <small class="form-help">{help}</small>}
  </fieldset>
);

export interface SwatchOption<T> {
  readonly value: T;
  /** Read aloud and shown on hover; a locked one also says how to unlock it. */
  readonly label: string;
  readonly swatch: ComponentChildren;
  readonly locked?: boolean;
  /** A short name written under the picture, with `named`. */
  readonly name?: string;
  /** A mark over the picture, such as "New". */
  readonly badge?: ComponentChildren;
}

interface SwatchesProps<T> {
  /** Shared `name` of the inputs, also the prefix of their ids (`${name}-${value}`). */
  readonly name: string;
  readonly legend: ComponentChildren;
  readonly value: T;
  readonly options: readonly SwatchOption<T>[];
  readonly onChange: (value: T) => void;
  /** Each picture with its name under it, in a grid. */
  readonly named?: boolean;
  /** Locked ones can be picked too, to try them on; the form says they cannot be kept. */
  readonly tryLocked?: boolean;
  /** The legend is only read aloud, where a heading or a tab already says what the choice is. */
  readonly hideLegend?: boolean;
}

/** One choice among many small pictures: native radio inputs, with a padlock over the ones not earned yet. */
export const Swatches = <T,>({ name, legend, value, options, onChange, named = false, tryLocked = false, hideLegend = false }: SwatchesProps<T>) => (
  <fieldset class={`ligungi-swatches${named ? ' ligungi-swatches--named' : ''}`}>
    <legend class={hideLegend ? 'ligungi-sr-only' : 'ligungi-choice__legend'}>{legend}</legend>
    <div class="ligungi-swatches__options">
      {options.map((option) => {
        const id = `${name}-${String(option.value)}`;
        const checked = option.value === value;
        return (
          <label key={id} for={id} class={`ligungi-swatches__option${checked ? ' is-checked' : ''}${option.locked ? ' is-locked' : ''}`} title={option.label}>
            <input
              class="ligungi-choice__input"
              type="radio"
              id={id}
              name={name}
              checked={checked}
              disabled={option.locked && !tryLocked}
              aria-label={option.label}
              onChange={() => onChange(option.value)}
            />
            {option.swatch}
            {named && option.name && (
              <span class="ligungi-swatches__name" aria-hidden="true">
                {option.name}
              </span>
            )}
            {option.badge && (
              <span class="ligungi-swatches__badge" aria-hidden="true">
                {option.badge}
              </span>
            )}
            {option.locked && (
              <svg class="ligungi-swatches__lock" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                <circle cx="9" cy="9" r="9" />
                <path d="M5.5 8h7v5h-7zM7 8V6.2a2 2 0 0 1 4 0V8" />
              </svg>
            )}
          </label>
        );
      })}
    </div>
  </fieldset>
);

export interface TabOption<T extends string> {
  readonly value: T;
  readonly label: ComponentChildren;
}

interface TabsProps<T extends string> {
  /** Prefix of the ids of the tabs and their panels (`${id}-tab-${value}`, `${id}-panel-${value}`). */
  readonly id: string;
  readonly label: string;
  readonly value: T;
  readonly options: readonly TabOption<T>[];
  readonly onChange: (value: T) => void;
  /** Smaller, as the tabs inside another tab. */
  readonly inner?: boolean;
}

/** Tabs over panels of one form (ARIA tabs: the arrow keys move between them, Tab goes into the panel). */
export const Tabs = <T extends string>({ id, label, value, options, onChange, inner = false }: TabsProps<T>) => {
  const move = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1 : (index + step + options.length) % options.length;
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    onChange(options[target]!.value);
    (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus();
  };
  return (
    <div class={`ligungi-tabs${inner ? ' ligungi-tabs--inner' : ''}`} role="tablist" aria-label={label}>
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          id={`${id}-tab-${option.value}`}
          aria-selected={option.value === value}
          aria-controls={`${id}-panel-${option.value}`}
          tabIndex={option.value === value ? 0 : -1}
          class={option.value === value ? 'is-on' : undefined}
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => move(event, index)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
};

/** The panel of the tab that is on. */
export const TabPanel = ({ id, value, children }: { readonly id: string; readonly value: string; readonly children: ComponentChildren }) => (
  <div role="tabpanel" id={`${id}-panel-${value}`} aria-labelledby={`${id}-tab-${value}`} class="ligungi-tabs__panel">
    {children}
  </div>
);

interface SliderProps<T> {
  readonly id: string;
  readonly label: ComponentChildren;
  /** The values it steps through, in order; they need not be evenly spaced. */
  readonly values: readonly T[];
  readonly value: T;
  readonly format?: (value: T) => string;
  readonly onChange: (value: T) => void;
}

/**
 * A range input over a list of values (1, 2, 3, 5, 10... minutes), labelled, with the chosen value written beside it.
 * The arrow keys step through the list; a value missing from it shows as the first one.
 */
export const Slider = <T,>({ id, label, values, value, format = String, onChange }: SliderProps<T>) => {
  const index = Math.max(0, values.indexOf(value));
  const text = format(values[index]!);
  return (
    <div class="ligungi-slider">
      <label class="ligungi-slider__label" for={id}>
        {label}
      </label>
      <input
        id={id}
        class="ligungi-slider__input"
        type="range"
        min={0}
        max={values.length - 1}
        step={1}
        value={index}
        aria-valuetext={text}
        onInput={(event) => onChange(values[Number((event.target as HTMLInputElement).value)]!)}
      />
      <output class="ligungi-slider__value" for={id}>
        {text}
      </output>
    </div>
  );
};

export const SubmitButton = ({ children, disabled = false }: { children: ComponentChildren; disabled?: boolean }) => (
  <div class="ligungi-actions">
    <button type="submit" class="button ligungi-submit" disabled={disabled}>
      {children}
    </button>
  </div>
);

interface DisclosureProps {
  readonly title: ComponentChildren;
  /** Beside the title, as a pill: how many of the options inside are on. */
  readonly badge?: ComponentChildren;
  /** Under the title: what the options inside are set to, readable while it is closed. */
  readonly summary?: ComponentChildren;
  readonly children: ComponentChildren;
}

/** Options kept out of the way until asked for: a row that opens below itself, saying while closed what is set inside. */
export const Disclosure = ({ title, badge, summary, children }: DisclosureProps) => (
  <details class="ligungi-disclosure">
    <summary class="ligungi-disclosure__summary">
      <span class="ligungi-disclosure__title">{title}</span>
      {badge !== undefined && <span class="ligungi-disclosure__badge">{badge}</span>}
      {summary !== undefined && <span class="ligungi-disclosure__note">{summary}</span>}
    </summary>
    <div class="ligungi-disclosure__body">{children}</div>
  </details>
);

interface SaveBarProps {
  /** Unsaved changes: the bar stays at the bottom of the screen and offers to drop them. */
  readonly dirty: boolean;
  readonly busy?: boolean;
  /** What happened last (saved, an error) or that there are unsaved changes; read out when it changes. */
  readonly status: ComponentChildren;
  readonly saveLabel: ComponentChildren;
  readonly discardLabel: ComponentChildren;
  readonly onDiscard: () => void;
  /** Something stops the save (an item only tried on): the button stays off. */
  readonly blocked?: boolean;
}

/** The save action of a long form, in place of SubmitButton: it follows the screen while there is something to save. */
export const SaveBar = ({ dirty, busy = false, status, saveLabel, discardLabel, onDiscard, blocked = false }: SaveBarProps) => (
  <div class={`ligungi-save-bar${dirty ? ' is-dirty' : ''}`}>
    <p class="ligungi-save-bar__status" role="status">
      {status}
    </p>
    {dirty && (
      <button type="button" class="button button-empty" disabled={busy} onClick={onDiscard}>
        {discardLabel}
      </button>
    )}
    <button type="submit" class="button" disabled={busy || !dirty || blocked}>
      {saveLabel}
    </button>
  </div>
);

interface ColorFieldProps {
  readonly id: string;
  readonly label: ComponentChildren;
  /** `#rrggbb`. */
  readonly value: string;
  readonly onChange: (value: string) => void;
}

/** A color picker (the browser's own) with the chosen value written beside it. */
export const ColorField = ({ id, label, value, onChange }: ColorFieldProps) => (
  <Field label={label} htmlFor={id}>
    <span class="ligungi-color">
      <input type="color" id={id} class="ligungi-color__input" value={value} onInput={(event) => onChange((event.target as HTMLInputElement).value)} />
      <code class="ligungi-color__value">{value}</code>
    </span>
  </Field>
);

interface ToggleProps {
  readonly id: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  /** Accessible name; the visible label is usually a `SettingRow` title pointing at `id`. */
  readonly label: string;
  readonly disabled?: boolean;
}

/** On/off switch (lila's cmn-toggle) for settings that are simply on or off. */
export const Toggle = ({ id, checked, onChange, label, disabled = false }: ToggleProps) => (
  <span class="cmn-toggle">
    <input
      type="checkbox"
      role="switch"
      id={id}
      checked={checked}
      disabled={disabled}
      aria-label={label}
      onChange={(event) => onChange((event.target as HTMLInputElement).checked)}
    />
    <label for={id} title={label} />
  </span>
);

interface SettingRowProps {
  readonly title: ComponentChildren;
  readonly help?: ComponentChildren;
  /** Id of the control, so the title also toggles it (switches). */
  readonly htmlFor?: string;
  /** Puts the control under the text, for wide controls such as option groups. */
  readonly stacked?: boolean;
  readonly children: ComponentChildren;
}

/** One setting: its name and a short explanation, with the control beside them (or below, when `stacked`). */
export const SettingRow = ({ title, help, htmlFor, stacked = false, children }: SettingRowProps) => (
  <div class={`ligungi-setting${stacked ? ' ligungi-setting--stacked' : ''}`}>
    <div class="ligungi-setting__text">
      {htmlFor ? (
        <label class="ligungi-setting__title" for={htmlFor}>
          {title}
        </label>
      ) : (
        <span class="ligungi-setting__title">{title}</span>
      )}
      {help !== undefined && <small class="ligungi-setting__help">{help}</small>}
    </div>
    <div class="ligungi-setting__control">{children}</div>
  </div>
);

/** What an EmailField says, in the page's language. */
export interface EmailFieldTexts {
  /** The address is not one the server takes: the same text as its `invalidEmail` error. */
  readonly invalid: string;
  /** The sentence around the button with the suggested address. */
  readonly didYouMean: (fix: ComponentChildren) => ComponentChildren;
  /** The name of that button. */
  readonly use: (address: string) => string;
}

/** How long a suggestion is on screen before a submit may go ahead without it. */
const FIX_READ_MS = 1000;

/** The state of an EmailField, kept by its form: `ready()` in the form's submit says whether to send it. */
export interface EmailFieldState {
  readonly value: string;
  /** The address is checked and found invalid: shown once the player left the field or submitted. */
  readonly invalid: boolean;
  /** A fix for a mistyped domain, shown after the player left the field or submitted. */
  readonly fix: string | null;
  readonly input: (value: string) => void;
  readonly leave: () => void;
  readonly apply: (address: string) => void;
  readonly reset: () => void;
  /**
   * False when the form must not be sent yet: an invalid address (which the server would refuse), or a suggestion the
   * player has not had time to read, which a second submit then lets through.
   */
  readonly ready: () => boolean;
  readonly ref: { current: HTMLInputElement | null };
}

export const useEmailField = (): EmailFieldState => {
  const [value, setValue] = useState('');
  const [touched, setTouched] = useState(false);
  const [hint, setHint] = useState(false);
  const shown = useRef<{ fix: string; at: number } | null>(null);
  const ref = useRef<HTMLInputElement | null>(null);
  const address = value.trim();
  const fix = hint ? suggestEmail(address) : null;
  const show = () => {
    const next = suggestEmail(address);
    if (next && shown.current?.fix !== next) shown.current = { fix: next, at: Date.now() };
    setHint(true);
  };
  return {
    value,
    invalid: touched && address !== '' && !isValidEmail(address),
    fix,
    input: (next) => {
      setValue(next);
      setHint(false);
    },
    leave: () => {
      if (address !== '') setTouched(true);
      show();
    },
    apply: (next) => {
      setValue(next);
      setHint(false);
      ref.current?.focus();
    },
    reset: () => {
      setValue('');
      setTouched(false);
      setHint(false);
      shown.current = null;
    },
    ready: () => {
      setTouched(true);
      if (!isValidEmail(address)) {
        ref.current?.focus();
        return false;
      }
      const next = suggestEmail(address);
      const seen = shown.current;
      show();
      return next === null || (seen?.fix === next && Date.now() - seen.at >= FIX_READ_MS);
    },
    ref,
  };
};

interface EmailFieldProps {
  readonly id: string;
  readonly label: ComponentChildren;
  readonly help?: ComponentChildren;
  readonly state: EmailFieldState;
  readonly texts: EmailFieldTexts;
}

/**
 * An email address, checked by the server's own rule (`isValidEmail`) once the player leaves it, and with a fix for a
 * mistyped domain (`gmial.com`) that one click puts in place. The suggestion never stops the form for good.
 */
export const EmailField = ({ id, label, help, state, texts }: EmailFieldProps) => (
  <Field label={label} htmlFor={id} invalid={state.invalid} {...(help !== undefined ? { help } : {})}>
    <input
      ref={state.ref}
      id={id}
      type="email"
      class="form-control"
      autoComplete="email"
      required
      maxLength={EMAIL_MAX_LENGTH}
      spellcheck={false}
      value={state.value}
      aria-invalid={state.invalid ? 'true' : undefined}
      aria-describedby={state.invalid ? `${id}-error` : undefined}
      onInput={(event) => state.input((event.target as HTMLInputElement).value)}
      onBlur={state.leave}
    />
    <div class="ligungi-email-field" aria-live="polite">
      {state.invalid && (
        <p id={`${id}-error`} class="error">
          {texts.invalid}
        </p>
      )}
      {state.fix && (
        <p class="ligungi-email-field__fix">
          {texts.didYouMean(
            <button type="button" class="ligungi-link-button" aria-label={texts.use(state.fix)} onClick={() => state.apply(state.fix!)}>
              {state.fix}
            </button>,
          )}
        </p>
      )}
    </div>
  </Field>
);
