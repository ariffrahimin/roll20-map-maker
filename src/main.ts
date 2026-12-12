import { App } from './app';
import { WebPlatform } from './platform/web';
import './ui/styles.css';

const host = document.getElementById('app')!;
void App.create(host, new WebPlatform());
