// The bottom bar (board #70): fixed to the bottom of the window, Plan (usage ring + "% left", its usage card) on the
// left and Settings on the right. Both open upward. The header's click-outside and Escape handlers close the menu.
import { UsageRings } from '../header/Limits'
import { SettingsMenu } from '../header/SettingsMenu'

export function Footer() {
  return (
    <footer className="ft">
      <div className="ft-in">
        <dl className="ft-plan"><UsageRings /></dl>
        <div className="ft-set"><SettingsMenu /></div>
      </div>
    </footer>
  )
}
