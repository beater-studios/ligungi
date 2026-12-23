// SPDX-FileCopyrightText: 2026 Beater Studios and the ligungi contributors
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from 'preact/hooks';
import { EmblemPicture } from '../../emblems/Emblem.tsx';
import { SiteIcon } from '../../players/ProfileAbout.tsx';
import { QrCode } from '../../components/QrCode.tsx';
import {
  Checkbox,
  ColorField,
  Disclosure,
  EmailField,
  Field,
  FieldRow,
  OptionCards,
  RadioGroup,
  SaveBar,
  Select,
  SettingRow,
  Slider,
  SubmitButton,
  Swatches,
  TabPanel,
  Tabs,
  Toggle,
  useEmailField,
} from '../../components/ui.tsx';
import { Example, Section } from './parts.tsx';

export const FormsSection = () => {
  const [mode, setMode] = useState('advanced');
  const [tab, setTab] = useState<'one' | 'two'>('one');
  const [color, setColor] = useState('#e3c389');
  const [minutes, setMinutes] = useState(10);
  const [sliderSeconds, setSliderSeconds] = useState(30);
  const [switched, setSwitched] = useState(true);
  const [checked, setChecked] = useState(true);
  const [choice, setChoice] = useState<'white' | 'random' | 'black'>('random');
  const [level, setLevel] = useState(2);
  const [swatch, setSwatch] = useState<'fox' | 'owl' | 'dragon'>('fox');
  const [dirty, setDirty] = useState(true);
  const email = useEmailField();
  return (
    <Section id="forms" title="Forms" note="components/ui.tsx">
      <form class="form3 ligungi-ds__form" onSubmit={(e) => e.preventDefault()}>
        <Field label="Field with select and help" htmlFor="ds-mode" help="Help text sits under the control.">
          <Select
            id="ds-mode"
            value={mode}
            options={[
              { value: 'intro', label: 'Introductory' },
              { value: 'advanced', label: 'Advanced' },
            ]}
            onChange={setMode}
          />
        </Field>
        <FieldRow>
          <Field label="FieldRow: left" htmlFor="ds-min">
            <Select id="ds-min" value={minutes} options={[5, 10, 15].map((m) => ({ value: m, label: m }))} onChange={setMinutes} />
          </Field>
          <Field label="FieldRow: right" htmlFor="ds-text">
            <input id="ds-text" class="form-control" placeholder="Text input (.form-control)" />
          </Field>
        </FieldRow>
        <Field
          label={
            <>
              <SiteIcon site="youtube" /> Prefixed input (.ligungi-prefixed): only the end of an address is typed
            </>
          }
          htmlFor="ds-prefixed"
        >
          <div class="ligungi-prefixed">
            <span class="ligungi-prefixed__prefix" aria-hidden="true">
              youtube.com/@
            </span>
            <input id="ds-prefixed" class="form-control" value="gon" readOnly />
          </div>
        </Field>
        <Checkbox id="ds-check" checked={checked} onChange={setChecked} label="Checkbox" help="Optional help, aligned with the label." />
        <Checkbox id="ds-check-off" checked={false} onChange={() => {}} label="Disabled checkbox" disabled />
        <Swatches
          name="ds-swatch"
          legend="Swatches: one choice among many small pictures, some locked"
          value={swatch}
          options={(['fox', 'owl', 'dragon'] as const).map((symbol) => ({
            value: symbol,
            label: symbol,
            swatch: <EmblemPicture emblem={{ symbol, color: 'indigo', pattern: 'plain', frame: 'plain' }} size={44} />,
            locked: symbol === 'dragon',
          }))}
          onChange={setSwatch}
        />
        <Swatches
          name="ds-swatch-named"
          legend="Named swatches (named, tryLocked): a grid with names, where a locked one can be tried on"
          value={swatch}
          named
          tryLocked
          options={(['fox', 'owl', 'dragon'] as const).map((symbol) => ({
            value: symbol,
            label: symbol,
            name: symbol,
            swatch: <EmblemPicture emblem={{ symbol, color: 'teal', pattern: 'plain', frame: 'plain' }} size={48} />,
            locked: symbol === 'dragon',
            ...(symbol === 'owl' ? { badge: 'New' } : {}),
          }))}
          onChange={setSwatch}
        />
        <Tabs
          id="ds-tabs"
          label="Example tabs"
          value={tab}
          options={[
            { value: 'one', label: 'Tabs' },
            { value: 'two', label: 'Arrow keys move' },
          ]}
          onChange={setTab}
        />
        <TabPanel id="ds-tabs" value={tab}>
          <Tabs
            inner
            id="ds-inner"
            label="Inner tabs"
            value={tab}
            options={[
              { value: 'one', label: 'Inner' },
              { value: 'two', label: 'Tabs' },
            ]}
            onChange={setTab}
          />
        </TabPanel>
        <Field label="RadioGroup">
          <RadioGroup
            name="ds-color"
            value={choice}
            options={[
              { value: 'white', label: 'White' },
              { value: 'random', label: 'Random' },
              { value: 'black', label: 'Black' },
            ]}
            onChange={setChoice}
          />
        </Field>
        <SubmitButton>SubmitButton</SubmitButton>
      </form>
      <Example label="SaveBar: the save action of a long form (the account profile) in place of SubmitButton; it sticks to the bottom of the screen while there are unsaved changes, with Discard beside Save">
        <form
          class="form3"
          style={{ width: '100%' }}
          onSubmit={(e) => {
            e.preventDefault();
            setDirty(false);
          }}
        >
          <SaveBar
            dirty={dirty}
            status={dirty ? 'Unsaved changes.' : <span class="ligungi-success">Saved.</span>}
            saveLabel="Save"
            discardLabel="Discard"
            onDiscard={() => setDirty(false)}
          />
          {!dirty && (
            <button type="button" class="button button-empty" style={{ marginTop: '0.75rem' }} onClick={() => setDirty(true)}>
              Make a change
            </button>
          )}
        </form>
      </Example>
      <Example label="Disclosure: options few people need, closed until asked for (the unofficial rules of a casual game); while closed, the pill says how many are on and the line under the title which">
        <div class="form3" style={{ width: '100%' }}>
          <Disclosure title="Unofficial rules" badge="1 on" summary="free draft">
            <Field label="Draft" htmlFor="ds-draft" help="Each player places pieces until declaring done; the draft ends only when both are done.">
              <Select
                id="ds-draft"
                value="free"
                options={[
                  { value: 'book', label: 'Rulebook' },
                  { value: 'free', label: 'Free' },
                ]}
                onChange={() => undefined}
              />
            </Field>
          </Disclosure>
        </div>
      </Example>
      <Example label="Settings rows (SettingRow + Toggle, OptionCards for choices), as on the preferences page">
        <div class="form3" style={{ width: '100%' }}>
          <SettingRow title="Toggle setting" help="Simple on or off settings use a switch; the title toggles it too." htmlFor="ds-switch">
            <Toggle id="ds-switch" checked={switched} onChange={setSwitched} label="Toggle setting" />
          </SettingRow>
          <div class="ligungi-setting">
            <OptionCards
              name="ds-stacked"
              legend="Choice setting"
              layout="segmented"
              value={choice}
              options={[
                { value: 'white', label: 'White' },
                { value: 'random', label: 'Random' },
                { value: 'black', label: 'Black' },
              ]}
              onChange={setChoice}
              help="A choice among a few options is a segmented OptionCards in a .ligungi-setting row."
            />
          </div>
        </div>
      </Example>
      <Example label="Slider: a value from a list (not a numeric range), label and value on one row; arrow keys step through the list">
        <div class="form3" style={{ display: 'grid', gap: '0.75rem', width: '100%', maxWidth: '30rem' }}>
          <Slider id="ds-slider-minutes" label="Minutes" values={[1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180]} value={minutes} onChange={setMinutes} />
          <Slider
            id="ds-slider-seconds"
            label="Seconds per move"
            values={[10, 20, 30, 60]}
            value={sliderSeconds}
            format={(s) => `${s} s`}
            onChange={setSliderSeconds}
          />
        </div>
      </Example>
      <Example label="OptionCards: one choice among a few, as cards (layout cards, row or segmented), with an optional byline; cards stack on phones">
        <div style={{ display: 'grid', gap: '1.25rem', width: '100%' }}>
          <OptionCards
            name="ds-cards"
            legend="Level"
            value={level}
            options={[1, 2, 3].map((n) => ({ value: n, badge: n, label: ['Random', 'Greedy', 'Careful'][n - 1]!, hint: 'One line of help.' }))}
            onChange={setLevel}
          />
          <OptionCards
            name="ds-byline"
            legend="Opponent (byline: who made an option, small beside its label)"
            value={level}
            options={[
              { value: 1, label: 'Built-in', hint: 'One line of help.' },
              { value: 2, label: 'Komugi', byline: 'by chessai', hint: 'One line of help.' },
            ]}
            onChange={setLevel}
          />
          <OptionCards
            name="ds-row"
            legend="Your colour"
            layout="row"
            value={choice}
            options={(['white', 'random', 'black'] as const).map((value) => ({
              value,
              label: value,
              icon: <span class={`ligungi-choice__disc ligungi-choice__disc--${value}`} aria-hidden="true" />,
            }))}
            onChange={setChoice}
          />
          <OptionCards
            name="ds-segmented"
            legend="Mode"
            layout="segmented"
            value={mode}
            options={['intro', 'beginner', 'intermediate', 'advanced'].map((value) => ({ value, label: value }))}
            onChange={setMode}
          />
        </div>
      </Example>
      <Example label="ColorField, and .ligungi-warnings for things worth fixing that are not errors">
        <div class="ligungi-custom-board">
          <FieldRow>
            <ColorField id="ds-color" label="Board color" value={color} onChange={setColor} />
          </FieldRow>
          <ul class="ligungi-warnings">
            <li>Lines and coordinates are hard to see.</li>
          </ul>
        </div>
      </Example>
      <Example label="EmailField: the server's own check once the field is left, and a one-click fix for a mistyped domain (type gon@gmial.com, then leave the field)">
        <form class="form3" onSubmit={(event) => event.preventDefault()}>
          <EmailField
            id="ds-email"
            label="Email"
            help="Checked with isValidEmail; the fix comes from suggestEmail."
            state={email}
            texts={{
              invalid: 'Enter a valid email address.',
              didYouMean: (fix) => <>Did you mean {fix}?</>,
              use: (address) => `Use ${address}`,
            }}
          />
        </form>
      </Example>
      <Example label="Two-step verification (account page): QrCode, a code field, recovery codes">
        <div class="ligungi-two-factor__setup">
          <QrCode text="otpauth://totp/ligungi:Example?secret=JBSWY3DPEHPK3PXP&issuer=ligungi" label="QR code example" />
          <div class="form3">
            <p class="ligungi-two-factor__key">
              Key: <code>JBSW Y3DP EHPK 3PXP</code>
            </p>
            <Field label="Code from the app" htmlFor="ds-code" help="Monospaced, with one-time-code autocomplete.">
              <input id="ds-code" class="form-control ligungi-code-input" autoComplete="one-time-code" value="123 456" readOnly />
            </Field>
            <ol class="ligungi-recovery__codes">
              {['kmpei-7uyqm', 'sfeg3-pead2', 'wwzr3-pw374', '6gdzu-6dydt'].map((code) => (
                <li key={code}>
                  <code>{code}</code>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </Example>
    </Section>
  );
};
