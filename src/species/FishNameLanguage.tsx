import { useState } from 'react'
import ModDialog from '../moderation/ModDialog'
import { saveFishLanguage, useFishLanguage, useSavedFishLanguage } from './fishLanguage'
import type { FishLanguage } from './catalogue'

export function LanguageField({ value, change }: { value: FishLanguage; change: (v: FishLanguage) => void }) {
  return (
    <div className="fish-language">
      <label>
        Fish Name Language
        <select value={value} onChange={(e) => change(e.target.value as FishLanguage)}>
          <option value="en">English</option>
          <option value="sv">Svenska</option>
        </select>
      </label>
      {value !== 'en' && (
        <p>
          Note: Fish names in languages other than English may vary by region or be unavailable for some
          species.
        </p>
      )}
    </div>
  )
}
export default function FishNameLanguage() {
  return <LanguageField value={useFishLanguage()} change={saveFishLanguage} />
}
export function FirstFishLanguage() {
  const saved = useSavedFishLanguage()
  const [choice, setChoice] = useState<FishLanguage>('en')
  if (saved) return null
  return (
    <ModDialog title="Choose fish names" close={() => saveFishLanguage(choice)}>
      <LanguageField value={choice} change={setChoice} />
      <button type="button" onClick={() => saveFishLanguage(choice)}>
        Continue
      </button>
    </ModDialog>
  )
}
