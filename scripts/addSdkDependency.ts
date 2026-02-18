import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

interface PackageJson {
  dependencies?: Record<string, string>;
  [key: string]: any;
}

const packageJsonPath = path.join(__dirname, '..', 'package.json');
const sdkPath = path.join(__dirname, '..', 'v1-sdk-itachi', 'sdk.tgz');

if (fs.existsSync(sdkPath)) {
  console.log('Adding SDK as a dependency...');
  
  const packageJsonContent = fs.readFileSync(packageJsonPath, 'utf8');
  const packageJson: PackageJson = JSON.parse(packageJsonContent);
  
  if (!packageJson.dependencies) {
    packageJson.dependencies = {};
  }
  
  packageJson.dependencies['@hashstackdev/itachi-sdk'] = `file:./v1-sdk-itachi/sdk.tgz`;
  
  fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
  
  console.log('SDK added to package.json. Installing dependencies...');
  
  try {
    execSync('yarn install', { stdio: 'inherit' });
    console.log('SDK installed successfully.');
  } catch (error) {
    console.error('Failed to install dependencies:', error);
    process.exit(1);
  }
} else {
  console.log('SDK tarball not found. Skipping SDK installation.');
}
