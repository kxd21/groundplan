/**
 * How to bring the saved `.lp5` profile into the Loupedeck app. The steps
 * follow the Loupedeck app (6.x) as it is on screen: the Main Profile menu at
 * the top, Import profile at its foot, a file picker that opens in Downloads.
 */
export function LoupedeckSteps({ appName, files }: { appName: string; files: string[] }) {
  const file =
    files.length === 1
      ? `“${files[0]}”`
      : `the file whose name matches that Device (${files.map((f) => `“${f}”`).join(' or ')})`;
  return (
    <ol className="loupedeck-steps">
      <li>
        Open the Loupedeck app. At the top left, <b>Device</b> shows which Loupedeck is selected (Live or CT).
      </li>
      <li>
        At the top, click <b>Main Profile</b>.
      </li>
      <li>
        At the bottom of that list, click <b>Import profile</b>.
      </li>
      <li>
        In <b>Downloads</b>, choose {file} and click <b>Import</b>. (Double-clicking the file does nothing; Loupedeck
        only imports it from this menu.)
      </li>
      <li>
        <b>{appName}</b> now shows under <b>Application Profiles</b>. Make sure <b>Adapt to App</b> is on: the{' '}
        {appName} keys then come up by themselves whenever {appName} is in front.
      </li>
      <li>
        If Loupedeck asks which application the profile is for, pick <b>{appName}</b>.
      </li>
    </ol>
  );
}
