import { Section } from '../../components/ui.tsx';
import { HeaderSettings } from '../../components/HeaderSettings.tsx';
import { OwnPictures } from '../../components/OwnPictures.tsx';
import { useAppearance } from '../../lib/appearance.ts';
import { msg, t as tr } from '../../lib/i18n.ts';
import { appearanceSeg } from './appearanceSeg.tsx';

/** Settings, Home: the header and how apps look, on this browser. */
export function HomeTab() {
  const seg = appearanceSeg(useAppearance());
  return (
      <>
      <Section title="Home header" id="home-header" className="span-all">
        <HeaderSettings />
      </Section>

      <Section title="Default app appearance">
        <div className="choice-row">
          {seg('homeApps', [
            ['tiles', msg('Tiles with a live number')],
            ['patchbay', msg('Icons')],
          ])}
        </div>
        <p className="settings-note">
          {tr('An Apps widget can have its own look, set in Arrange board.')}
        </p>
      </Section>

      <Section title="Pictures" count={tr('on every device')} id="pictures" className="span-all">
        <OwnPictures label={tr('Pictures')} />
      </Section>

      </>
  );
}
