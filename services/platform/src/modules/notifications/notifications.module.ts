import { Module } from '@nestjs/common';
import { NotificationConfigService } from './notification-config.service';
import {
  ChannelConfigsController,
  NotificationsController,
  NotificationTemplatesController,
  OptInsController,
} from './notifications.controller';
import { NotificationsService } from './notifications.service';

@Module({
  controllers: [
    NotificationTemplatesController,
    ChannelConfigsController,
    OptInsController,
    NotificationsController,
  ],
  providers: [NotificationConfigService, NotificationsService],
})
export class NotificationsModule {}
