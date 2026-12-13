import path from 'node:path';
import Mocha from 'mocha';

export function run(): Promise<void> {
  const mocha = new Mocha({ ui: 'tdd', color: false });
  mocha.addFile(path.join(__dirname, 'extension.test.js'));

  return new Promise((resolve, reject) => {
    mocha.run((failures) => {
      const testCount = mocha.suite.total();
      if (testCount === 0) {
        reject(new Error('Integration test suite contains zero tests.'));
      } else if (failures > 0) {
        reject(new Error(`${failures} integration test(s) failed.`));
      } else {
        resolve();
      }
    });
  });
}
