import fs from 'fs';
import path from 'path';
import { Autolink } from '../../src/services/autolinker';

describe('autolink', function autolinkSpec() {
  const fixturesDir = path.join(__dirname, 'autolinker-fixtures');
  fs.readdirSync(fixturesDir)
    .filter((filename) => filename.indexOf('-in.html') !== -1)
    .forEach((filename) => {
      it(`should properly autolink a variety of email bodies ${filename}`, () => {
        const div = document.createElement('div');
        const inputPath = path.join(fixturesDir, filename);
        const expectedPath = inputPath.replace('-in', '-out');

        const input = fs.readFileSync(inputPath).toString();
        // The HTML parser turns every CR into LF, so the fixture is compared the same way
        // (some fixtures carry stray carriage returns).
        const expected = fs.readFileSync(expectedPath).toString().replace(/\r\n?/g, '\n');

        div.innerHTML = input;
        Autolink(div, { async: false, telAggressiveMatch: false });

        // if (div.innerHTML !== expected) {
        //   const inputPath = path.join(fixturesDir, filename);
        //   const actualPath = inputPath.replace('-in', '-actual');
        //   fs.writeFileSync(actualPath, div.innerHTML);
        // }
        expect(div.innerHTML).toEqual(expected);
      });
    });
});
