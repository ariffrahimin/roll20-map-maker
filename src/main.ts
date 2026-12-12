import { WebPlatform } from './platform/web';
import { startShell } from './ui/shell';
import './ui/styles.css';

void startShell(document.getElementById('app')!, new WebPlatform());
