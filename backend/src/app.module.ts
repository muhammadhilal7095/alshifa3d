import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { AuthGuard, Public } from './common/auth';
import { EnvelopeInterceptor, ErrorFilter } from './common/http';
import { DatabaseModule, Db } from './database/db';
import { AppointmentsModule } from './modules/appointments.module';
import { AuthModule } from './modules/auth.module';
import { BackupModule } from './modules/backup.module';
import { ClinicModule } from './modules/clinic.module';
import { DoctorsModule } from './modules/doctors.module';
import { DocumentsModule } from './modules/documents.module';
import { ExpensesModule } from './modules/expenses.module';
import { InvoicesModule } from './modules/invoices.module';
import { JobsModule } from './modules/jobs.module';
import { LabSheetModule } from './modules/lab-sheet.module';
import { LaboratoryModule } from './modules/laboratory.module';
import { PatientsModule } from './modules/patients.module';
import { PaymentsModule } from './modules/payments.module';
import { PayrollModule } from './modules/payroll.module';
import { ReportsModule } from './modules/reports.module';
import { ServicesModule } from './modules/services.module';
import { SettingsModule } from './modules/settings.module';
import { UsersModule } from './modules/users.module';

@Controller('health')
class HealthController {
  constructor(private db: Db) {}
  @Public() @Get() async health() { await this.db.one('SELECT 1'); return { status: 'ok' }; }
}

@Module({
  imports: [
    DatabaseModule, ScheduleModule.forRoot(), ThrottlerModule.forRoot([{ ttl: 60_000, limit: 300 }]),
    AuthModule, UsersModule, SettingsModule, DocumentsModule, DoctorsModule, PatientsModule, ServicesModule, AppointmentsModule, ClinicModule, LaboratoryModule, LabSheetModule,
    InvoicesModule, PaymentsModule, PayrollModule, ExpensesModule, ReportsModule, JobsModule, BackupModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor }, { provide: APP_FILTER, useClass: ErrorFilter }],
})
export class AppModule {}
